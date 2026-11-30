import { Component } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Ocurrió un error inesperado en la interfaz.'
    };
  }

  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        style={{
          minHeight: '100vh',
          background: '#FAFAFA',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '1.5rem',
          fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif"
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '420px',
            background: '#FFFFFF',
            border: '1px solid #E7E9EE',
            borderTop: '3px solid #F29718',
            borderRadius: '7px',
            padding: '1.75rem',
            boxShadow: '0 8px 24px rgba(76, 86, 100, 0.1)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: '0.85rem'
          }}
        >
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '6px',
              background: '#FFF7EB',
              border: '1px solid #FAD59B',
              color: '#F29718',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <AlertTriangle size={24} />
          </div>

          <h2 style={{ margin: 0, fontSize: '1.22rem', fontWeight: 600, color: '#4C5664' }}>
            Algo salió mal en esta pantalla
          </h2>

          <p style={{ margin: 0, fontSize: '0.88rem', color: '#6E7885', lineHeight: 1.5 }}>
            {this.state.errorMessage}
          </p>

          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              marginTop: '0.35rem',
              height: '40px',
              padding: '0 1.2rem',
              borderRadius: '5px',
              border: 'none',
              background: '#F29718',
              color: '#FFFFFF',
              fontSize: '0.9rem',
              fontWeight: 500,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              cursor: 'pointer'
            }}
          >
            <RefreshCw size={16} />
            <span>Recargar aplicación</span>
          </button>
        </div>
      </div>
    );
  }
}
