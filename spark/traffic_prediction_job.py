#!/usr/bin/env python3
"""
Batch Spark ML job: read traffic_observations, train RandomForest on lag/rolling features,
predict short-term vehicle count per camera, persist to traffic_predictions + traffic_model_metrics, optionally backtests past forecasts.

Run with: spark-submit [--jars postgresql.jar]| --packages org.postgresql:postgresql:42.7.3 ...
"""
from __future__ import annotations

import argparse
import math
import sys
from datetime import datetime, timedelta, timezone

from pyspark.ml import Pipeline
from pyspark.ml.evaluation import RegressionEvaluator
from pyspark.ml.feature import StringIndexer, VectorAssembler
from pyspark.ml.regression import RandomForestRegressor
from pyspark.sql import DataFrame, SparkSession, Window
from pyspark.sql import functions as F
from pyspark.sql.functions import broadcast
from pyspark.sql.types import (
    BooleanType,
    DoubleType,
    IntegerType,
    StringType,
    StructField,
    StructType,
    TimestampType,
)


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _jdbc_url(host: str, port: int, db: str) -> str:
    return f"jdbc:postgresql://{host}:{port}/{db}"


def _jdbc_props(user: str, password: str) -> dict:
    return {
        "driver": "org.postgresql.Driver",
        "user": user,
        "password": password,
        "stringtype": "unspecified",
    }


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Spark ML batch prediction for HK traffic observations (camera vehicle counts)."
    )
    p.add_argument(
        "--db-host",
        default="traffic-postgres.default.svc.cluster.local",
        help="Postgres JDBC host",
    )
    p.add_argument("--db-port", type=int, default=5432, help="Postgres port")
    p.add_argument("--db-name", default="traffic_monitoring", help="Database name")
    p.add_argument("--db-user", default="traffic_user", help="Database user")
    p.add_argument("--db-password", default="traffic_password", help="Database password")
    p.add_argument(
        "--horizon-minutes", type=int, default=15, help="Forecast horizon in minutes"
    )
    p.add_argument(
        "--bucket-minutes",
        type=int,
        default=2,
        help="Time bucket size for aggregation (minutes)",
    )
    p.add_argument(
        "--min-training-rows",
        type=int,
        default=100,
        help="Minimum clean feature rows needed to train model",
    )
    p.add_argument(
        "--model-name",
        default="spark_random_forest_vehicle_count",
        help="Stored model_name in Postgres",
    )
    p.add_argument(
        "--model-version",
        default="v1",
        help="Stored model_version",
    )
    p.add_argument(
        "--max-cameras",
        type=int,
        default=None,
        help="Restrict to top N cameras by observation count (demo sizing)",
    )
    p.add_argument(
        "--dry-run",
        action="store_true",
        help="Train/eval/backtest transforms only; skip JDBC writes (predictions/metrics/backtests)",
    )
    p.add_argument(
        "--disable-backtest",
        action="store_true",
        help="Do not compare past predictions to aggregated actuals",
    )
    p.add_argument(
        "--backtest-grace-minutes",
        type=int,
        default=5,
        help="Only evaluate rows with target_time <= now UTC minus these minutes",
    )
    p.add_argument(
        "--backtest-lookback-hours",
        type=int,
        default=24,
        help="Only consider predictions whose target_time is within this many hours of the grace cutoff",
    )
    p.add_argument(
        "--rf-max-bins",
        type=int,
        default=512,
        help="RandomForest maxBins; must be >= distinct camera_id/region/district labels after indexing",
    )
    return p.parse_args(argv)


def read_jdbc(
    spark: SparkSession, args: argparse.Namespace, dbtable: str
) -> DataFrame:
    url = _jdbc_url(args.db_host, args.db_port, args.db_name)
    props = _jdbc_props(args.db_user, args.db_password)
    return spark.read.jdbc(url=url, table=dbtable, properties=props)


def write_metrics_and_exit(
    spark: SparkSession,
    args: argparse.Namespace,
    url: str,
    props: dict,
    *,
    horizon_minutes: int,
    notes: str,
    n_train: int | None = None,
    n_test: int | None = None,
    mae: float | None = None,
    rmse: float | None = None,
    b_mae: float | None = None,
    b_rmse: float | None = None,
) -> None:
    if args.dry_run:
        print(f"[dry-run] would write metrics with notes={notes!r}")
        return
    row = (
        (
            args.model_name,
            args.model_version,
            _utc_now(),
            horizon_minutes,
            n_train,
            n_test,
            float(mae) if mae is not None else None,
            float(rmse) if rmse is not None else None,
            float(b_mae) if b_mae is not None else None,
            float(b_rmse) if b_rmse is not None else None,
            notes[:2000],
        ),
    )
    schema = StructType(
        [
            StructField("model_name", StringType(), False),
            StructField("model_version", StringType(), True),
            StructField("trained_at", TimestampType(), False),
            StructField("horizon_minutes", IntegerType(), False),
            StructField("num_training_rows", IntegerType(), True),
            StructField("num_test_rows", IntegerType(), True),
            StructField("mae", DoubleType(), True),
            StructField("rmse", DoubleType(), True),
            StructField("baseline_mae", DoubleType(), True),
            StructField("baseline_rmse", DoubleType(), True),
            StructField("notes", StringType(), True),
        ]
    )
    spark.createDataFrame(row, schema=schema).write.jdbc(
        url=url,
        table="traffic_model_metrics",
        mode="append",
        properties=props,
    )


def congestion_column(pred_col, p50_eff, p80_eff):
    """
    Camera-level traffic-density proxy from YOLO counts (not true congestion).

    Hybrid absolute floors plus percentile-informed bands: near-zero histories used to
    make p50/p80 near 0 no longer label small fractional predictions as "high". Counts below
    2 vehicles stay low until crossing data-driven thresholds that never sit below
    absolute minima (2 / 6) after ``greatest``.
    """
    eff_low = F.greatest(F.coalesce(p50_eff, F.lit(2.0)), F.lit(2.0))
    eff_high = F.greatest(F.coalesce(p80_eff, F.lit(6.0)), F.lit(6.0))
    return (
        F.when(pred_col.isNull(), F.lit(None).cast(StringType()))
        .when(pred_col < F.lit(1.0), F.lit("low"))
        .when(pred_col < F.lit(2.0), F.lit("low"))
        .when(pred_col <= eff_low, F.lit("low"))
        .when(pred_col <= eff_high, F.lit("medium"))
        .otherwise(F.lit("high"))
    )


def run_backtest(
    spark: SparkSession,
    args: argparse.Namespace,
    url: str,
    props: dict,
    aggregated: DataFrame,
    cam_pct: DataFrame,
    global_p50: float,
    global_p80: float,
) -> int:
    """
    Compare stale predictions to bucketed actual_vehicle_count (same logic as inference).
    Returns number of rows appended to traffic_prediction_backtests (may be less than joined if JDBC fails).
    """
    now_ts = _utc_now()
    cut_hi = now_ts - timedelta(minutes=max(0, args.backtest_grace_minutes))
    cut_lo = now_ts - timedelta(hours=max(1, args.backtest_lookback_hours))

    print(
        f"[backtest] window target_time ∈ [{cut_lo.isoformat()}, {cut_hi.isoformat()}] "
        f"(grace={args.backtest_grace_minutes}m lookback={args.backtest_lookback_hours}h)"
    )

    try:
        preds_full = spark.read.jdbc(
            url=url,
            table="traffic_predictions",
            properties=props,
        )
        n_preds_table = preds_full.count()
        print(f"[backtest] traffic_predictions rows (total read)={n_preds_table}")
    except Exception as e:
        print(f"[backtest] cannot read traffic_predictions: {e} — skipping backtest")
        return 0

    try:
        evaluated = spark.read.jdbc(
            url=url,
            table="traffic_prediction_backtests",
            properties=props,
        ).select("prediction_id")
        n_already_total = evaluated.count()
        print(
            f"[backtest] traffic_prediction_backtests existing rows "
            f"(distinct prediction refs) scanned={n_already_total}"
        )
    except Exception as e:
        print(f"[backtest] cannot read traffic_prediction_backtests: {e} — skipping backtest")
        return 0

    preds_prep = preds_full.select(
        F.col("id").cast("long").alias("prediction_id"),
        F.col("camera_id").cast("string"),
        F.to_timestamp(F.col("prediction_made_at")).alias("prediction_made_at"),
        F.to_timestamp(F.col("target_time")).alias("target_bucket"),
        F.col("target_time"),
        F.col("horizon_minutes").cast("int"),
        F.col("predicted_vehicle_count").cast("double"),
        F.col("predicted_congestion_level").cast("string"),
        F.col("model_name").cast("string"),
        F.col("model_version").cast("string"),
    ).filter(
        (F.col("target_bucket") >= F.lit(cut_lo).cast(TimestampType()))
        & (F.col("target_bucket") <= F.lit(cut_hi).cast(TimestampType()))
    )

    n_in_win = preds_prep.count()
    print(f"[backtest] predictions in target_time window={n_in_win}")

    excluded = preds_prep.join(evaluated.distinct(), "prediction_id", "inner")
    already_in_window = excluded.count()

    eligible = preds_prep.join(
        evaluated.select("prediction_id").distinct(),
        "prediction_id",
        "left_anti",
    )
    n_eligible = eligible.count()
    print(f"[backtest] already evaluated matching window (~rows)={already_in_window}")
    print(f"[backtest] eligible (not yet in backtests table)={n_eligible}")

    if n_eligible == 0:
        print("[backtest] no eligible predictions — nothing to do")
        return 0

    actual_prep = aggregated.select(
        F.col("camera_id").cast("string"),
        F.to_timestamp(F.col("bucket_ts")).alias("target_bucket"),
        F.col("current_count").cast("double").alias("actual_vehicle_count"),
    )

    joined = eligible.join(actual_prep, ["camera_id", "target_bucket"], "inner")

    nj = joined.count()
    print(f"[backtest] joined with aggregated buckets (actual available)={nj}")
    if nj == 0:
        print(
            "[backtest] zero joins — buckets may missing (polling gap) "
            "or target_time mismatch vs bucket_ts"
        )
        return 0

    pct_j = joined.join(cam_pct, ["camera_id"], "left")
    gb = spark.createDataFrame(
        [(float(global_p50), float(global_p80))],
        ["gp50", "gp80"],
    ).limit(1)
    pct_j = pct_j.crossJoin(broadcast(gb))
    pct_j = pct_j.withColumn(
        "p50_eff",
        F.coalesce(F.col("p50_cam"), F.col("gp50")),
    ).withColumn(
        "p80_eff",
        F.coalesce(F.col("p80_cam"), F.col("gp80")),
    ).withColumn(
        "actual_congestion_level",
        congestion_column(
            F.col("actual_vehicle_count"),
            F.col("p50_eff"),
            F.col("p80_eff"),
        ),
    )

    errs = pct_j.withColumn(
        "absolute_error",
        F.abs(F.col("predicted_vehicle_count") - F.col("actual_vehicle_count")),
    ).withColumn(
        "squared_error",
        F.pow(F.col("predicted_vehicle_count") - F.col("actual_vehicle_count"), F.lit(2.0)),
    ).withColumn(
        "congestion_match",
        F.when(
            F.col("predicted_congestion_level").isNull()
            | F.col("actual_congestion_level").isNull(),
            F.lit(None).cast(BooleanType()),
        ).otherwise(F.col("predicted_congestion_level") == F.col("actual_congestion_level")),
    ).withColumn("evaluated_at", F.lit(now_ts).cast(TimestampType()))

    stats_rows = errs.agg(
        F.mean("absolute_error").alias("mae_bt"),
        F.sqrt(F.mean("squared_error")).alias("rmse_bt"),
        F.avg(F.col("congestion_match").cast("double")).alias("conc_acc_bt"),
    ).collect()
    st = stats_rows[0]
    ma = st["mae_bt"]
    rm = st["rmse_bt"]
    ca = st["conc_acc_bt"]
    if ma is not None and rm is not None:
        line = (
            f"[backtest] batch MAE={float(ma):.4f} RMSE={float(rm):.4f}"
        )
        if ca is not None and not isinstance(ca, str):
            line += f" congestion_accuracy≈{float(ca):.3f}"
        print(line)

    backtest_out = errs.select(
        F.col("prediction_id"),
        F.col("camera_id"),
        F.col("prediction_made_at"),
        F.col("target_time"),
        F.col("horizon_minutes"),
        F.col("predicted_vehicle_count"),
        F.col("actual_vehicle_count"),
        F.col("absolute_error"),
        F.col("squared_error"),
        F.col("predicted_congestion_level"),
        F.col("actual_congestion_level"),
        F.col("congestion_match"),
        F.col("model_name"),
        F.col("model_version"),
        F.col("evaluated_at"),
    )

    n_out = backtest_out.count()
    print(f"[backtest] staged rows ready for JDBC={n_out}")

    if args.dry_run:
        print("[dry-run] skip JDBC write to traffic_prediction_backtests")
        return 0

    try:
        backtest_out.write.jdbc(
            url=url,
            table="traffic_prediction_backtests",
            mode="append",
            properties=props,
        )
        print(f"[backtest] wrote traffic_prediction_backtests rows={n_out}")
        return int(n_out)
    except Exception as e:
        msg = str(e).lower()
        if "23505" in msg or "unique" in msg or "duplicate" in msg:
            print(
                f"[backtest] WARNING: unique constraint on prediction_id — "
                f"possible concurrent run: {e}"
            )
            return 0
        raise


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    url = _jdbc_url(args.db_host, args.db_port, args.db_name)
    props = _jdbc_props(args.db_user, args.db_password)

    bucket_minutes = args.bucket_minutes
    requested_horizon_minutes = args.horizon_minutes
    if bucket_minutes < 1:
        print("error: bucket-minutes must be >= 1", file=sys.stderr)
        return 1
    horizon_steps = max(
        1, int(round(requested_horizon_minutes / float(bucket_minutes)))
    )
    effective_horizon_minutes = horizon_steps * bucket_minutes
    print(
        f"requested_horizon_minutes={requested_horizon_minutes} "
        f"bucket_minutes={bucket_minutes} horizon_steps={horizon_steps} "
        f"effective_horizon_minutes={effective_horizon_minutes}"
    )

    spark = (
        SparkSession.builder.appName("traffic-spark-prediction")
        .master("local[*]")
        .config("spark.sql.shuffle.partitions", "8")
        .getOrCreate()
    )
    spark.sparkContext.setLogLevel("WARN")

    try:
        try:
            obs = read_jdbc(spark, args, "traffic_observations").select(
                F.col("camera_id"),
                F.col("captured_at"),
                F.col("total_vehicle_count"),
            )
        except Exception as e:
            print(f"FATAL: cannot read Postgres traffic_observations: {e}", file=sys.stderr)
            return 1

        try:
            cams_raw = read_jdbc(spark, args, "traffic_cameras").select(
                F.col("camera_id"),
                F.coalesce(F.col("region"), F.lit("UNKNOWN")).alias("region_j"),
                F.coalesce(F.col("district"), F.lit("UNKNOWN")).alias("district_j"),
            )
        except Exception as e:
            print(f"FATAL: cannot read Postgres traffic_cameras: {e}", file=sys.stderr)
            return 1

        obs_n = obs.count()
        print(f"read traffic_observations rows={obs_n}")
        print(f"read traffic_cameras rows={cams_raw.count()}")

        if args.max_cameras is not None and args.max_cameras > 0:
            tops = (
                obs.groupBy("camera_id")
                .count()
                .orderBy(F.desc("count"))
                .limit(args.max_cameras)
                .select("camera_id")
            )
            obs = obs.join(tops, "camera_id", "inner")
            print(f"after --max-cameras={args.max_cameras}: obs rows ~ {obs.count()}")

        if obs.rdd.isEmpty():
            print("warning: zero observations — exiting gracefully")
            write_metrics_and_exit(
                spark,
                args,
                url,
                props,
                horizon_minutes=effective_horizon_minutes,
                notes="INSUFFICIENT_DATA: no observations",
            )
            return 0

        obs_ts = obs.withColumn(
            "captured_at_ts",
            F.to_timestamp(F.col("captured_at").cast("string")),
        ).filter(F.col("captured_at_ts").isNotNull())

        blk = bucket_minutes * 60
        bucketed = (
            obs_ts.withColumn(
                "bucket_epoch",
                (F.floor(F.unix_timestamp("captured_at_ts") / blk) * blk).cast(
                    "long"
                ),
            )
            .withColumn(
                "bucket_ts",
                F.to_timestamp(F.from_unixtime(F.col("bucket_epoch"))),
            )
            .groupBy("camera_id", "bucket_ts")
            .agg(F.avg(F.col("total_vehicle_count")).alias("current_count"))
        )

        aggregated = bucketed.join(cams_raw, "camera_id", "left").select(
            F.col("camera_id"),
            F.coalesce(F.col("region_j"), F.lit("UNKNOWN")).alias("region_j"),
            F.coalesce(F.col("district_j"), F.lit("UNKNOWN")).alias("district_j"),
            F.col("bucket_ts"),
            F.col("current_count").cast("double"),
        )

        feat_n_agg = aggregated.count()
        print(f"aggregated time-bucket rows (all cameras)= {feat_n_agg}")

        cam_pct = aggregated.groupBy("camera_id").agg(
            F.percentile_approx(F.col("current_count"), 0.5).alias("p50_cam"),
            F.percentile_approx(F.col("current_count"), 0.8).alias("p80_cam"),
        )

        gp_collect = aggregated.agg(
            F.percentile_approx(F.col("current_count"), 0.5).alias("gp50"),
            F.percentile_approx(F.col("current_count"), 0.8).alias("gp80"),
        ).collect()
        if gp_collect:
            grp = gp_collect[0]
            g50 = grp["gp50"]
            g80 = grp["gp80"]
            if g50 is None or g80 is None:
                g50, g80 = 5.0, 10.0
                print("[fallback] global percentiles unavailable; using thresholds 5/10")
            else:
                print(f"[global percentile fallback] gp50={g50:.3f} gp80={g80:.3f}")
        else:
            g50, g80 = 5.0, 10.0
            print("[fallback] empty aggregation for global percentiles; using 5/10")

        if not args.disable_backtest:
            run_backtest(
                spark,
                args,
                url,
                props,
                aggregated,
                cam_pct,
                float(g50),
                float(g80),
            )

        wcam = Window.partitionBy("camera_id").orderBy("bucket_ts")

        feats = aggregated
        feats = feats.withColumn("lag_1_count", F.lag("current_count", 1).over(wcam))
        feats = feats.withColumn("lag_2_count", F.lag("current_count", 2).over(wcam))
        feats = feats.withColumn("lag_3_count", F.lag("current_count", 3).over(wcam))
        feats = feats.withColumn(
            "rolling_mean_3",
            F.avg("current_count").over(wcam.rowsBetween(-2, 0)),
        )
        feats = feats.withColumn(
            "rolling_mean_5",
            F.avg("current_count").over(wcam.rowsBetween(-4, 0)),
        )
        feats = feats.withColumn(
            "rolling_max_5",
            F.max("current_count").over(wcam.rowsBetween(-4, 0)),
        )
        feats = feats.withColumn(
            "count_delta_1",
            F.col("current_count") - F.col("lag_1_count"),
        )
        feats = feats.withColumn("hour_of_day", F.hour("bucket_ts").cast("double"))
        feats = feats.withColumn("day_of_week", F.dayofweek("bucket_ts").cast("double"))
        feats = feats.withColumn(
            "future_count",
            F.lead("current_count", horizon_steps).over(wcam),
        )

        training_required = [
            "future_count",
            "lag_1_count",
            "lag_2_count",
            "lag_3_count",
            "rolling_mean_3",
            "rolling_mean_5",
            "rolling_max_5",
            "count_delta_1",
        ]
        inference_required = [
            "lag_1_count",
            "lag_2_count",
            "lag_3_count",
            "rolling_mean_3",
            "rolling_mean_5",
            "rolling_max_5",
            "count_delta_1",
        ]
        trainable = feats.dropna(subset=training_required)
        inference_ready = feats.dropna(subset=inference_required)

        nt = trainable.count()
        ni = inference_ready.count()
        print(f"[train] trainable rows (label + lags)= {nt}")
        print(f"[inference] inference_ready rows (lags only)= {ni}")
        print(f"--min-training-rows gate: {args.min_training_rows}")

        if nt < args.min_training_rows:
            msg = (
                f"INSUFFICIENT_DATA: need >= {args.min_training_rows} clean rows "
                f"after lag/lead; got {nt}"
            )
            print(f"WARNING: {msg}")
            write_metrics_and_exit(
                spark,
                args,
                url,
                props,
                horizon_minutes=effective_horizon_minutes,
                notes=msg,
                n_train=0,
                n_test=0,
            )
            return 0

        # Global chronological index for time-aware split (stable tie-break)
        wo = Window.orderBy(F.col("bucket_ts"), F.col("camera_id"))
        ranked = trainable.withColumn("_rid", F.row_number().over(wo))
        n_tot = nt
        split_at = max(1, int(math.floor(float(n_tot) * 0.8)))
        train_df = ranked.filter(F.col("_rid") <= split_at).drop("_rid")
        test_df = ranked.filter(F.col("_rid") > split_at).drop("_rid")
        tr_c = train_df.count()
        te_c = test_df.count()
        print(f"time-aware split (~80/20 chronological): train={tr_c} test={te_c}")

        if tr_c < 10 or te_c < 1:
            msg = (
                f"INSUFFICIENT_DATA_SPLIT: train_rows={tr_c} test_rows={te_c}; "
                "need workable train/test after split"
            )
            print(f"WARNING: {msg}")
            write_metrics_and_exit(
                spark,
                args,
                url,
                props,
                horizon_minutes=effective_horizon_minutes,
                notes=msg,
                n_train=int(tr_c),
                n_test=int(te_c),
            )
            return 0

        idx_cam = StringIndexer(
            inputCol="camera_id",
            outputCol="camera_ix",
            handleInvalid="keep",
            stringOrderType="frequencyDesc",
        )
        idx_reg = StringIndexer(
            inputCol="region_j",
            outputCol="region_ix",
            handleInvalid="keep",
            stringOrderType="frequencyDesc",
        )
        idx_dist = StringIndexer(
            inputCol="district_j",
            outputCol="district_ix",
            handleInvalid="keep",
            stringOrderType="frequencyDesc",
        )
        num_feats = [
            "camera_ix",
            "region_ix",
            "district_ix",
            "current_count",
            "lag_1_count",
            "lag_2_count",
            "lag_3_count",
            "rolling_mean_3",
            "rolling_mean_5",
            "rolling_max_5",
            "count_delta_1",
            "hour_of_day",
            "day_of_week",
        ]
        assembler = VectorAssembler(
            inputCols=num_feats,
            outputCol="features",
            handleInvalid="skip",
        )
        rf = RandomForestRegressor(
            labelCol="future_count",
            featuresCol="features",
            numTrees=50,
            maxDepth=5,
            maxBins=max(32, args.rf_max_bins),
            seed=42,
            subsamplingRate=1.0,
        )
        pipeline = Pipeline(stages=[idx_cam, idx_reg, idx_dist, assembler, rf])
        print("fitting RandomForestRegressor pipeline...")
        model = pipeline.fit(train_df)

        preds_test = model.transform(test_df)

        maev = (
            RegressionEvaluator(
                predictionCol="prediction",
                labelCol="future_count",
                metricName="mae",
            )
            .evaluate(preds_test)
        )
        rmsev = (
            RegressionEvaluator(
                predictionCol="prediction",
                labelCol="future_count",
                metricName="rmse",
            )
            .evaluate(preds_test)
        )

        errs = preds_test.withColumn(
            "_be", F.abs(F.col("future_count") - F.col("current_count"))
        ).withColumn(
            "_mse_b",
            (F.col("future_count") - F.col("current_count"))
            * (F.col("future_count") - F.col("current_count")),
        )
        bm = errs.agg(F.mean("_be")).collect()[0][0]
        brmse = errs.agg(F.sqrt(F.mean("_mse_b"))).collect()[0][0]

        baseline_mae = float(bm) if bm is not None else float("nan")
        baseline_rmse = float(brmse) if brmse is not None else float("nan")
        print(f"Model test MAE={maev:.4f} RMSE={rmsev:.4f}")
        print(
            f"Baseline persistence (predict future with current bucket count) "
            f"MAE={baseline_mae:.4f} RMSE={baseline_rmse:.4f}"
        )

        # Latest feature-complete row per camera (does NOT require known future_count)
        w_last = Window.partitionBy("camera_id").orderBy(F.col("bucket_ts").desc())
        latest_rows = (
            inference_ready.withColumn("_rn", F.row_number().over(w_last))
            .filter(F.col("_rn") == 1)
            .drop("_rn")
        )
        nl = latest_rows.count()
        print(f"[inference] latest rows cameras={nl}")

        if nl == 0:
            msg = (
                "INSUFFICIENT_INFERENCE_ROWS: no cameras have enough lag history "
                "for prediction"
            )
            print(f"WARNING: {msg}")
            write_metrics_and_exit(
                spark,
                args,
                url,
                props,
                horizon_minutes=effective_horizon_minutes,
                notes=msg,
                n_train=int(tr_c),
                n_test=int(te_c),
                mae=float(maev),
                rmse=float(rmsev),
                b_mae=baseline_mae,
                b_rmse=baseline_rmse,
            )
            return 0

        max_bt_rows = latest_rows.select(F.max("bucket_ts").alias("m")).collect()
        mx_bt = max_bt_rows[0]["m"]
        print(
            f"[inference] latest bucket_ts (max over per-camera latest rows)={mx_bt} "
            f"(requested_horizon_minutes={requested_horizon_minutes} "
            f"effective_horizon_minutes={effective_horizon_minutes})"
        )

        preds_inf = model.transform(latest_rows)
        preds_adj = preds_inf.withColumn(
            "predicted_vehicle_count_raw", F.col("prediction")
        ).withColumn(
            "predicted_vehicle_count",
            F.when(F.col("prediction") < 0.0, F.lit(0.0)).otherwise(F.col("prediction")),
        )

        pct_join = preds_adj.join(cam_pct, ["camera_id"], how="left")
        gp_broadcast = spark.createDataFrame(
            [(float(g50), float(g80))], ["gp50", "gp80"]
        ).limit(1)
        pred_j = pct_join.crossJoin(broadcast(gp_broadcast))
        pred_j = pred_j.withColumn(
            "p50_eff", F.coalesce(F.col("p50_cam"), F.col("gp50"))
        ).withColumn("p80_eff", F.coalesce(F.col("p80_cam"), F.col("gp80")))
        pred_out = pred_j.withColumn(
            "predicted_congestion_level",
            congestion_column(
                F.col("predicted_vehicle_count"),
                F.col("p50_eff"),
                F.col("p80_eff"),
            ),
        )

        # target_time aligned to bucket grid: latest inference bucket_ts + effective_horizon_minutes
        horizon_sec = F.lit(int(effective_horizon_minutes * 60))
        pred_written = pred_out.withColumn(
            "prediction_made_at", F.lit(_utc_now()).cast(TimestampType())
        ).withColumn(
            "target_time",
            F.to_timestamp(F.from_unixtime(F.unix_timestamp("bucket_ts") + horizon_sec)),
        ).withColumn(
            "horizon_minutes", F.lit(effective_horizon_minutes).cast("int")
        ).withColumn(
            "model_name", F.lit(args.model_name)
        ).withColumn("model_version", F.lit(args.model_version))

        out_sel = pred_written.select(
            F.col("camera_id"),
            F.col("prediction_made_at"),
            F.col("target_time"),
            F.col("horizon_minutes"),
            F.col("predicted_vehicle_count"),
            F.col("predicted_congestion_level"),
            F.col("model_name"),
            F.col("model_version"),
        )

        n_pred_out = out_sel.count()
        print(f"prediction rows staged for write={n_pred_out}")

        if n_pred_out > 0:
            ttr = out_sel.select(
                F.min("target_time").alias("tmin"),
                F.max("target_time").alias("tmax"),
            ).collect()[0]
            print(
                f"[inference] target_time range: {ttr['tmin']} to {ttr['tmax']} "
                f"(bucket_ts + effective_horizon_minutes={effective_horizon_minutes}; "
                f"requested was {requested_horizon_minutes})"
            )

        metrics_notes = (
            f"Spark MLlib RF train={tr_c} test={te_c} "
            f"horizon_steps={horizon_steps} "
            f"requested_horizon_minutes={requested_horizon_minutes} "
            f"effective_horizon_minutes={effective_horizon_minutes}"
        )
        write_metrics_and_exit(
            spark,
            args,
            url,
            props,
            horizon_minutes=effective_horizon_minutes,
            notes=metrics_notes,
            n_train=int(tr_c),
            n_test=int(te_c),
            mae=float(maev),
            rmse=float(rmsev),
            b_mae=baseline_mae,
            b_rmse=baseline_rmse,
        )

        if args.dry_run:
            print("[dry-run] skip JDBC writes to traffic_predictions")
        else:
            out_sel.write.jdbc(
                url=url,
                table="traffic_predictions",
                mode="append",
                properties=props,
            )
            print(f"wrote traffic_predictions rows={n_pred_out}")

        return 0

    finally:
        spark.stop()


if __name__ == "__main__":
    raise SystemExit(main())
