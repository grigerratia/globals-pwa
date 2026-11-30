import { useState, useEffect } from 'react';
import { X, Camera, ChevronDown, ChevronUp, Send, FileText, Flame, Calendar, Upload } from 'lucide-react';
import VoiceNoteRecorder from './VoiceNoteRecorder';
import { createPropuesta } from '../../services/propuestasService';
import CameraCaptureModal from '../Common/CameraCaptureModal';
import styles from './CreatePropuestaModal.module.scss';

function computePresetDate(daysAhead) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(17, 0, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function CreatePropuestaModal({ session, disenadores = [], onClose, onCreated }) {
  const sortedDesigners = [...disenadores].sort(
    (a, b) => (a.activas || 0) - (b.activas || 0) || (a.nombre || '').localeCompare(b.nombre || '')
  );
  const minLoad = sortedDesigners.length > 0 ? sortedDesigners[0].activas || 0 : 0;

  const [clienteEmpresa, setClienteEmpresa] = useState('');
  const [titulo, setTitulo] = useState('');
  const [disenadorId, setDisenadorId] = useState(sortedDesigners[0]?.id || '');
  const [voiceNote, setVoiceNote] = useState(null);
  const [descripcion, setDescripcion] = useState('');
  const [files, setFiles] = useState([]);
  const [filePreviews, setFilePreviews] = useState([]);

  const [datePreset, setDatePreset] = useState('2d');
  const [customDate, setCustomDate] = useState(() => computePresetDate(2));
  const [urgente, setUrgente] = useState(false);

  const [showMore, setShowMore] = useState(false);
  const [clienteContacto, setClienteContacto] = useState('');
  const [clienteTelefono, setClienteTelefono] = useState('');
  const [ubicacion, setUbicacion] = useState('');
  const [medidas, setMedidas] = useState('');
  const [materiales, setMateriales] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const previews = files.map((file) => ({
      file,
      url: file.type?.startsWith('image/') ? URL.createObjectURL(file) : null
    }));
    setFilePreviews(previews);
    return () => {
      previews.forEach((p) => { if (p.url) URL.revokeObjectURL(p.url); });
    };
  }, [files]);

  const resolveDeadline = () => {
    if (datePreset === 'hoy') return computePresetDate(0);
    if (datePreset === 'manana') return computePresetDate(1);
    if (datePreset === '2d') return computePresetDate(2);
    return customDate || null;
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
        fecha_limite: resolveDeadline(),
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
              value={clienteEmpresa}
              onChange={(e) => setClienteEmpresa(e.target.value)}
              placeholder="Cliente o empresa *"
              required
            />

            <input
              type="text"
              className={styles.input}
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="¿Qué diseñamos? (ej: Fachada con corpóreo) *"
              required
            />

            {/* Selector de diseñador siempre visible y ordenado por menor carga */}
            <div className={styles.designerSection}>
              <span className={styles.designerLabel}>
                Diseñador {sortedDesigners.length > 1 ? '· de menos a más cargado' : ''}
              </span>

              {sortedDesigners.length === 0 ? (
                <div className={styles.emptyDesignersHint}>
                  Aún no hay usuarios con el rol <strong>Diseñador Gráfico</strong>. Puedes crearlo sin asignar y luego asignar el rol en <strong>Admin/RRHH</strong>.
                </div>
              ) : (
                <div className={styles.pillScroll}>
                  {sortedDesigners.map((d) => {
                    const isLeastLoaded = (d.activas || 0) === minLoad;
                    return (
                      <button
                        type="button"
                        key={d.id}
                        className={`${styles.chip} ${disenadorId === d.id ? styles.selected : ''}`}
                        onClick={() => setDisenadorId(d.id)}
                      >
                        <span>{d.nombre}</span>
                        <span className={styles.chipCount}>
                          {d.activas === 0 ? 'Libre' : `${d.activas} act.`}
                        </span>
                        {isLeastLoaded && sortedDesigners.length > 1 && (
                          <span className={styles.bestBadge}>Menos cargado</span>
                        )}
                      </button>
                    );
                  })}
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
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={styles.photoBtn}
                  onClick={() => setShowCamera(true)}
                  disabled={submitting}
                  style={{ borderStyle: 'solid', borderColor: '#F29718', color: '#F29718', background: '#FFF7EB' }}
                >
                  <Camera size={16} />
                  <span>Tomar foto</span>
                </button>
                <label className={styles.photoBtn}>
                  <Upload size={16} />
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

            <div className={styles.pillScroll}>
              <button
                type="button"
                className={`${styles.chip} ${datePreset === 'hoy' ? styles.selected : ''}`}
                onClick={() => setDatePreset('hoy')}
              >
                Hoy
              </button>
              <button
                type="button"
                className={`${styles.chip} ${datePreset === 'manana' ? styles.selected : ''}`}
                onClick={() => setDatePreset('manana')}
              >
                Mañana
              </button>
              <button
                type="button"
                className={`${styles.chip} ${datePreset === '2d' ? styles.selected : ''}`}
                onClick={() => setDatePreset('2d')}
              >
                En 2 días
              </button>
              <button
                type="button"
                className={`${styles.chip} ${datePreset === 'custom' ? styles.selected : ''}`}
                onClick={() => setDatePreset('custom')}
              >
                <Calendar size={14} /> Otra
              </button>
              <button
                type="button"
                className={`${styles.chip} ${urgente ? styles.urgentSelected : ''}`}
                onClick={() => setUrgente((u) => !u)}
              >
                <Flame size={14} /> Urgente
              </button>
            </div>

            {datePreset === 'custom' && (
              <input
                type="datetime-local"
                className={styles.input}
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
              />
            )}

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
