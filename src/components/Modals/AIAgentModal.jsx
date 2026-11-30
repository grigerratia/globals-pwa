import { useState, useRef } from 'react';
import { X, Sparkles, Send, Mic } from 'lucide-react';
import { apiFetch } from '../../services/api';
import styles from './Modals.module.scss';

export default function AIAgentModal({ estadoPredefinido, estados = [], onClose, onProjectCreated }) {
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const recognitionRef = useRef(null);

  const toggleListening = () => {
    if (isListening) {
      if (recognitionRef.current) recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setErrorMsg('Tu navegador no soporta dictado directo. Escribe el texto.');
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'es-ES';
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onresult = (event) => {
      let finalTranscript = '';
      for (let i = 0; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript + ' ';
        }
      }
      if (finalTranscript) {
        setPrompt((prev) => (prev ? `${prev} ${finalTranscript.trim()}` : finalTranscript.trim()));
      }
    };

    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);

    recognition.start();
    recognitionRef.current = recognition;
    setIsListening(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!prompt.trim()) return;

    setLoading(true);
    setErrorMsg('');

    try {
      const { project: parsed } = await apiFetch('/api/ai/parse-project', {
        method: 'POST',
        body: JSON.stringify({ prompt, estados, estadoPredefinido })
      });

      const validFields = [
        'titulo',
        'cliente_nombre',
        'cliente_empresa',
        'cliente_telefono',
        'notas',
        'estado',
        'fecha_entrega'
      ];

      const finalData = {};
      for (const key of validFields) {
        if (parsed?.[key] !== undefined) finalData[key] = parsed[key];
      }

      if (!finalData.fecha_entrega || finalData.fecha_entrega === 'null') {
        finalData.fecha_entrega = null;
      } else if (typeof finalData.fecha_entrega === 'string') {
        const cleanDate = finalData.fecha_entrega.trim();
        if (/^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(cleanDate)) {
          const parts = cleanDate.split(/[/-]/);
          finalData.fecha_entrega = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
        }
      }

      if (estadoPredefinido && typeof estadoPredefinido === 'string') {
        finalData.estado = estadoPredefinido;
      }

      await onProjectCreated(finalData);
      onClose();
    } catch (err) {
      console.error(err);
      setErrorMsg(err.message || 'Hubo un error analizando el mensaje.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
          <h2 className={styles.title} style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Sparkles color="#F29718" /> Asistente de Proyectos IA
          </h2>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748b' }}>
            <X size={24} />
          </button>
        </div>

        <p style={{ color: '#475569', fontSize: '0.95rem', marginBottom: '1.5rem', lineHeight: 1.5 }}>
          Pega aquí el mensaje del cliente o los detalles del trabajo. La IA extraerá el título, empresa, contacto y lo clasificará automáticamente.
        </p>

        {errorMsg && (
          <div style={{ background: '#fee2e2', color: '#b91c1c', padding: '0.75rem', borderRadius: '4px', marginBottom: '1rem', fontSize: '0.9rem' }}>
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ej: Hola Globals, necesito un letrero luminoso para Farmatodo. Mi nombre es Carlos y mi número es 0414-1234567."
            style={{
              width: '100%',
              height: '150px',
              padding: '1rem',
              borderRadius: '4px',
              border: '1px solid #e2e8f0',
              fontFamily: 'inherit',
              resize: 'none',
              fontSize: '0.95rem',
              color: '#334155'
            }}
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem', marginTop: '1rem' }}>
            <button type="button" className={styles.btnCancel} onClick={onClose}>
              Cancelar
            </button>
            <button
              type="button"
              onClick={toggleListening}
              style={{
                background: isListening ? '#ef4444' : '#e2e8f0',
                color: isListening ? 'white' : '#475569',
                border: 'none',
                padding: '0.65rem',
                borderRadius: '4px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
              title={isListening ? 'Detener grabación' : 'Dictar por voz'}
            >
              <Mic size={20} />
            </button>
            <button
              type="submit"
              disabled={loading || !prompt.trim()}
              style={{
                background: 'linear-gradient(135deg, #F29718 0%, #6366f1 100%)',
                color: 'white',
                border: 'none',
                padding: '0.65rem 1.25rem',
                borderRadius: '4px',
                fontWeight: 600,
                cursor: loading ? 'wait' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                opacity: loading || !prompt.trim() ? 0.7 : 1
              }}
            >
              {loading ? 'Analizando...' : <><Send size={16} /> Procesar</>}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
