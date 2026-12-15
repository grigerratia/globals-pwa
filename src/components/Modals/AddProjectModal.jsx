import { useState } from 'react';
import { X, ChevronDown, ChevronUp } from 'lucide-react';
import styles from './AddProjectModal.module.scss';

export default function AddProjectModal({ columnaEstado = 'Sin Asignar', showPhase = true, onClose, onAdd }) {
  const [clienteEmpresa, setClienteEmpresa] = useState('');
  const [titulo, setTitulo] = useState('');
  const [notas, setNotas] = useState('');
  const [showMore, setShowMore] = useState(false);
  const [clienteNombre, setClienteNombre] = useState('');
  const [clienteTelefono, setClienteTelefono] = useState('');
  const [fechaEntrega, setFechaEntrega] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!clienteEmpresa.trim() && !titulo.trim()) return;

    setSaving(true);
    try {
      await onAdd({
        titulo: titulo.trim() || 'Generando título con IA...',
        cliente_empresa: clienteEmpresa.trim(),
        cliente_nombre: clienteNombre.trim(),
        cliente_telefono: clienteTelefono.trim(),
        fecha_entrega: fechaEntrega || null,
        notas: notas.trim(),
        estado: columnaEstado
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.overlay} onClick={() => !saving && onClose()}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <div>
            <h2>Nuevo trabajo</h2>
            {showPhase && columnaEstado && <span>Columna: {columnaEstado}</span>}
          </div>
          <button type="button" className={styles.closeBtn} onClick={onClose} disabled={saving}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', flex: 1 }}>
          <div className={styles.body}>
            <input
              type="text"
              className={styles.input}
              data-title-input="true"
              value={clienteEmpresa}
              onChange={(e) => setClienteEmpresa(e.target.value)}
              placeholder="Cliente o empresa *"
              autoFocus
              required
            />

            <input
              type="text"
              className={styles.input}
              data-title-input="true"
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Título del trabajo (opcional, la IA lo genera)"
            />

            <textarea
              className={styles.textarea}
              rows={3}
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              placeholder="¿Qué necesita el cliente? (medidas, tipo de aviso, detalles...)"
            />

            <button
              type="button"
              className={styles.moreToggle}
              onClick={() => setShowMore((v) => !v)}
            >
              {showMore ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              <span>Contacto y fecha de entrega (opcional)</span>
            </button>

            {showMore && (
              <div className={styles.moreGrid}>
                <input
                  type="text"
                  className={styles.input}
                  value={clienteNombre}
                  onChange={(e) => setClienteNombre(e.target.value)}
                  placeholder="Persona de contacto"
                />
                <input
                  type="tel"
                  className={styles.input}
                  value={clienteTelefono}
                  onChange={(e) => setClienteTelefono(e.target.value)}
                  placeholder="Teléfono / WhatsApp"
                />
                <div style={{ gridColumn: '1 / -1' }}>
                  <label className={styles.fieldLabel}>Fecha de entrega</label>
                  <input
                    type="date"
                    className={styles.input}
                    value={fechaEntrega}
                    onChange={(e) => setFechaEntrega(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>

          <div className={styles.footer}>
            <button type="submit" className={styles.submitBtn} disabled={saving}>
              {saving ? 'Creando...' : 'Crear proyecto'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
