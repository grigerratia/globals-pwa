import { useState, useEffect, useMemo, useRef } from 'react';
import { X, Camera, ChevronDown, ChevronUp, Send, FileText, Flame, Calendar, Upload } from 'lucide-react';
import VoiceNoteRecorder from './VoiceNoteRecorder';
import { createPropuesta } from '../../services/propuestasService';
import CameraCaptureModal from '../Common/CameraCaptureModal';
import styles from './CreatePropuestaModal.module.scss';

function formatSelectedDateParts(localDatetimeStr) {
  if (!localDatetimeStr) return null;
  const d = new Date(localDatetimeStr);
  if (isNaN(d.getTime())) return null;
  const date = d.toLocaleDateString('es-VE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
  const time = d.toLocaleTimeString('es-VE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
  return { date, time };
}

export default function CreatePropuestaModal({ session, disenadores = [], defaultDesignerId = '', onClose, onCreated }) {
  const sortedDesigners = [...disenadores].sort(
    (a, b) => (a.activas || 0) - (b.activas || 0) || (a.nombre || '').localeCompare(b.nombre || '')
  );

  const [clienteEmpresa, setClienteEmpresa] = useState('');
  const [titulo, setTitulo] = useState('');
  const [disenadorId, setDisenadorId] = useState(defaultDesignerId || sortedDesigners[0]?.id || '');
  const [voiceNote, setVoiceNote] = useState(null);
  const [descripcion, setDescripcion] = useState('');
  const [files, setFiles] = useState([]);

  const [fechaLimite, setFechaLimite] = useState('');
  const [urgente, setUrgente] = useState(false);
  const dateInputRef = useRef(null);

  const [showMore, setShowMore] = useState(false);
  const [clienteContacto, setClienteContacto] = useState('');
  const [clienteTelefono, setClienteTelefono] = useState('');
  const [ubicacion, setUbicacion] = useState('');
  const [medidas, setMedidas] = useState('');
  const [materiales, setMateriales] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [error, setError] = useState('');

  const filePreviews = useMemo(
    () =>
      files.map((file) => ({
        file,
        url: file.type?.startsWith('image/') ? URL.createObjectURL(file) : null
      })),
    [files]
  );

  useEffect(() => {
    return () => {
      filePreviews.forEach((p) => { if (p.url) URL.revokeObjectURL(p.url); });
    };
  }, [filePreviews]);

  const selectedDateParts = useMemo(() => formatSelectedDateParts(fechaLimite), [fechaLimite]);

  const openDatePicker = () => {
    const el = dateInputRef.current;
    if (!el) return;
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
        return;
      } catch {
        // Fallback focus
      }
    }
    el.focus();
    el.click();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!clienteEmpresa.trim()) {
      setError('Escribe el nombre del cliente o empresa.');
      return;
    }
    if (!titulo.trim()) {
      setError('Indica brevemente qué se va a diseñar.');
      return;
    }
    if (!descripcion.trim() && !voiceNote) {
      setError('Graba un audio o escribe una nota para el diseñador.');
      return;
    }

    setSubmitting(true);
    try {
      const hoja = {};
      if (medidas.trim()) hoja.medidas = medidas.trim();
      if (materiales.trim()) hoja.materiales_sugeridos = materiales.trim();

      const created = await createPropuesta({
        session,
        titulo,
        cliente_empresa: clienteEmpresa,
        cliente_contacto: clienteContacto,
        cliente_telefono: clienteTelefono,
        ubicacion,
        descripcion,
        prioridad: urgente ? 'urgente' : 'normal',
        disenador_id: disenadorId || null,
        fecha_limite: urgente ? null : (fechaLimite || null),
        hoja_levantamiento: hoja,
        files,
        voiceNote
      });

      onCreated?.(created);
      onClose();
    } catch (err) {
      setError(err.message || 'No se pudo enviar el encargo.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.overlay} onClick={() => !submitting && onClose()}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <h2>Nuevo encargo</h2>
          <button type="button" className={styles.closeBtn} onClick={onClose} disabled={submitting}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', flex: 1 }}>
          <div className={styles.body}>
            {error && <div className={styles.error}>{error}</div>}

            <input
              type="text"
              className={styles.input}
              data-title-input="true"
              value={clienteEmpresa}
              onChange={(e) => setClienteEmpresa(e.target.value)}
              placeholder="Cliente o empresa *"
              required
            />

            <input
              type="text"
              className={styles.input}
              data-title-input="true"
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="¿Qué diseñamos? (ej: Fachada con corpóreo) *"
              required
            />

            {/* Selector de diseñador ordenado de menor a mayor carga */}
            <div className={styles.designerSection}>
              <span className={styles.designerLabel}>Diseñador</span>

              {sortedDesigners.length === 0 ? (
                <div className={styles.emptyDesignersHint}>
                  No hay diseñadores activos registrados. Puedes enviarlo sin asignar.
                </div>
              ) : (
                <div className={styles.pillScroll}>
                  {sortedDesigners.map((d) => (
                    <button
                      type="button"
                      key={d.id}
                      className={`${styles.chip} ${disenadorId === d.id ? styles.selected : ''}`}
                      onClick={() => setDisenadorId(d.id)}
                    >
                      <span>{d.nombre}</span>
                      <span className={styles.chipCount}>
                        {d.activas === 0 ? 'Libre' : d.activas}
                      </span>
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`${styles.chip} ${disenadorId === '' ? styles.selected : ''}`}
                    onClick={() => setDisenadorId('')}
                  >
                    Sin asignar
                  </button>
                </div>
              )}
            </div>

            <VoiceNoteRecorder
              value={voiceNote}
              onChange={setVoiceNote}
              disabled={submitting}
              label="Grabar audio"
            />

            <textarea
              className={styles.textarea}
              rows={2}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="O escribe una nota rápida..."
            />

            <div className={styles.photoRow}>
              <div className={styles.photoActions}>
                <button
                  type="button"
                  className={styles.photoBtn}
                  onClick={() => setShowCamera(true)}
                  disabled={submitting}
                >
                  <Camera size={15} />
                  <span>Tomar foto</span>
                </button>
                <label className={styles.photoBtn}>
                  <Upload size={15} />
                  <span>{files.length > 0 ? `Archivos (${files.length})` : 'Galería / PDF'}</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*,application/pdf"
                    onChange={(e) => {
                      const picked = Array.from(e.target.files || []);
                      if (picked.length) setFiles((prev) => [...prev, ...picked].slice(0, 10));
                      e.target.value = '';
                    }}
                    disabled={submitting}
                  />
                </label>
              </div>

              {filePreviews.length > 0 && (
                <div className={styles.thumbs}>
                  {filePreviews.map((item, idx) => (
                    <div key={idx} className={styles.thumb}>
                      {item.url ? <img src={item.url} alt="" /> : <FileText size={18} color="#F29718" />}
                      <button
                        type="button"
                        onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                        disabled={submitting}
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className={styles.scheduleRow}>
              {!urgente && (
                <div className={styles.datePickerTrigger} onClick={openDatePicker}>
                  <Calendar size={16} className={styles.datePickerIcon} />
                  {selectedDateParts ? (
                    <div className={styles.stackedDateValue}>
                      <span className={styles.stackedDateDay}>{selectedDateParts.date}</span>
                      <strong className={styles.stackedDateTime}>{selectedDateParts.time}</strong>
                    </div>
                  ) : (
                    <span className={styles.datePlaceholder}>Seleccionar fecha y hora</span>
                  )}
                  <input
                    ref={dateInputRef}
                    type="datetime-local"
                    className={styles.nativeDateInput}
                    value={fechaLimite}
                    onChange={(e) => setFechaLimite(e.target.value)}
                    disabled={submitting}
                    aria-label="Fecha y hora límite"
                  />
                </div>
              )}

              <button
                type="button"
                className={`${styles.urgentBtn} ${urgente ? styles.urgentSelected : ''}`}
                onClick={() => setUrgente((u) => !u)}
                disabled={submitting}
              >
                <Flame size={15} />
                <span>{urgente ? 'Urgente · Carácter de urgencia' : 'Urgente'}</span>
              </button>
            </div>

            <button
              type="button"
              className={styles.moreToggle}
              onClick={() => setShowMore((v) => !v)}
            >
              {showMore ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              <span>Datos del cliente y medidas (opcional)</span>
            </button>

            {showMore && (
              <div className={styles.moreFields}>
                <input
                  type="text"
                  className={styles.input}
                  value={clienteContacto}
                  onChange={(e) => setClienteContacto(e.target.value)}
                  placeholder="Contacto"
                />
                <input
                  type="tel"
                  className={styles.input}
                  value={clienteTelefono}
                  onChange={(e) => setClienteTelefono(e.target.value)}
                  placeholder="Teléfono"
                />
                <input
                  type="text"
                  className={styles.input}
                  value={ubicacion}
                  onChange={(e) => setUbicacion(e.target.value)}
                  placeholder="Ubicación"
                />
                <input
                  type="text"
                  className={styles.input}
                  value={medidas}
                  onChange={(e) => setMedidas(e.target.value)}
                  placeholder="Medidas (ej: 4m x 1.5m)"
                />
                <input
                  type="text"
                  className={styles.input}
                  value={materiales}
                  onChange={(e) => setMateriales(e.target.value)}
                  placeholder="Materiales sugeridos"
                  style={{ gridColumn: '1 / -1' }}
                />
              </div>
            )}
          </div>

          <div className={styles.footer}>
            <button type="submit" className={styles.submitBtn} disabled={submitting}>
              <Send size={16} />
              <span>{submitting ? 'Enviando...' : 'Enviar a Diseño'}</span>
            </button>
          </div>
        </form>
      </div>
      {showCamera && (
        <CameraCaptureModal
          title="Foto de referencia"
          onCapture={(capturedFile) => setFiles((prev) => [...prev, capturedFile].slice(0, 10))}
          onClose={() => setShowCamera(false)}
        />
      )}
    </div>
  );
}
