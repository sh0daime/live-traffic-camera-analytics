import { Component } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[ErrorBoundary]', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center h-full min-h-[50vh] p-8 text-center">
          <div className="w-12 h-12 rounded-xl flex items-center justify-center mb-4"
            style={{ background: 'rgba(220,38,38,0.12)' }}>
            <AlertTriangle size={24} style={{ color: 'var(--danger)' }} />
          </div>
          <h2 className="text-[16px] font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
            Something went wrong
          </h2>
          <p className="text-[13px] max-w-md mb-5" style={{ color: 'var(--text-secondary)' }}>
            {this.state.error?.message || 'An unexpected error occurred in this component.'}
          </p>
          <button
            onClick={() => window.location.reload()}
            className="flex items-center gap-2 text-[13px] font-semibold px-4 py-2 rounded-lg transition-colors"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <RotateCcw size={14} />
            Reload page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
