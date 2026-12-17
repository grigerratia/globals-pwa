import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import jsPDF from 'jspdf';
import {
  X,
  Save,
  Camera,
  Upload,
  Download,
  Trash2,
  Palette,
  Rocket,
  WifiOff,
  MessageCircle
} from 'lucide-react';
import {
  saveLevantamiento,
  deleteLevantamiento,
  deleteRemovedLevantamientoPhotos,
  convertLevantamientoToPropuesta,
  convertLevantamientoToProject,
  syncLevantamientoPhotosToProject
} from '../../services/levantamientosService';
import {
  saveOfflineLevantamiento,
  deleteOfflineLevantamiento,
  isLikelyNetworkError
} from '../../utils/offlineLevantamientos';
import { SignedAttachment } from '../Propuestas/SignedMedia';
import CameraCaptureModal from '../Common/CameraCaptureModal';
import { formatDateTimeVE } from '../../utils/kanbanRules';
import { ROLES, isSuperAdmin, canAccessTrabajos, canCreateLevantamientos } from '../../config/roles';
import { dateInputToIso, isoToDateInput } from '../../services/pendientesService';
import { canEditLevantamiento } from '../../utils/visibility';
import styles from './LevantamientosHub.module.scss';

export default function LevantamientoEditorModal({
  session,
  profile,
  initialLev = null,
  prefillData = null,
  linkedProyecto = null,
  empleados = [],
  disenadores = [],
  isOnline = true,
  isAdmin: isAdminProp,
  canConvert = false,
  canDelete = false,
  onClose,
  onSaved
}) {
  const navigate = useNavigate();
  const isAdmin = isAdminProp !== undefined ? isAdminProp : isSuperAdmin(profile?.rol);
  const canCreateEffective = canCreateLevantamientos(profile?.rol);
  const canConvertEffective = Boolean(canConvert && (isAdmin || profile?.rol === ROLES.LIDER_CREATIVO));
  const canConvertToJob = Boolean(canConvertEffective && isAdmin && canAccessTrabajos(profile?.rol));
  const canDeleteEffective = Boolean(canDelete && isAdmin);
  const canEditDeadline =
    isAdmin || (!initialLev && !prefillData?.fecha_limite) || initialLev?.creado_por === session?.user?.id;
  const isOfflineItem = Boolean(initialLev?.isOfflinePending);
  const readOnly = Boolean(initialLev) && !canEditLevantamiento(initialLev, {
    userId: session?.user?.id,
    rol: profile?.rol
  });

  const [clienteEmpresa, setClienteEmpresa] = useState(
    initialLev?.cliente_empresa || prefillData?.cliente_empresa || linkedProyecto?.cliente_empresa || ''
  );
  const [clienteNombre, setClienteNombre] = useState(
    initialLev?.cliente_nombre || prefillData?.cliente_nombre || linkedProyecto?.cliente_nombre || ''
  );
  const [clienteTelefono, setClienteTelefono] = useState(
    initialLev?.cliente_telefono || prefillData?.cliente_telefono || linkedProyecto?.cliente_telefono || ''
  );
  const [ubicacion, setUbicacion] = useState(initialLev?.ubicacion || prefillData?.ubicacion || '');
  const [tipoTrabajo, setTipoTrabajo] = useState(
    initialLev?.tipo_trabajo || prefillData?.tipo_trabajo || linkedProyecto?.titulo || ''
  );
  const [medidas, setMedidas] = useState(initialLev?.medidas || '');
  const [materialesSugeridos, setMaterialesSugeridos] = useState(initialLev?.materiales_sugeridos || '');
  // Las observaciones técnicas se mantienen vacías cuando proviene de un pendiente dictado,
  // para que únicamente las redacte quien realiza el levantamiento en sitio.
  const [notas, setNotas] = useState(initialLev?.notas || '');
  const [responsableId, setResponsableId] = useState(
    initialLev?.responsable_id || prefillData?.responsable_id || session?.user?.id || ''
  );
  const [fechaLimite, setFechaLimite] = useState(
    isoToDateInput(initialLev?.fecha_limite || prefillData?.fecha_limite)
  );

  const [savedFotos, setSavedFotos] = useState(Array.isArray(initialLev?.fotos) ? initialLev.fotos : []);
  const [removedFotos, setRemovedFotos] = useState([]);
  const [offlinePendingFiles] = useState(Array.isArray(initialLev?.pendingFiles) ? initialLev.pendingFiles : []);
  const [newFiles, setNewFiles] = useState([]);
  const [showCamera, setShowCamera] = useState(false);

  const [selectedDisenadorId, setSelectedDisenadorId] = useState('');

  const [saving, setSaving] = useState(false);
  const [converting, setConverting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  const [okMsg, setOkMsg] = useState('');

  const offlinePreviews = useMemo(
    () =>
      offlinePendingFiles.map((pf) => ({
        name: pf.name,
        url: pf.blob && String(pf.type || '').startsWith('image/') ? URL.createObjectURL(pf.blob) : null
      })),
    [offlinePendingFiles]
  );

  const filePreviews = useMemo(
    () =>
      newFiles.map((f) => ({
        file: f,
        url: f.type?.startsWith('image/') ? URL.createObjectURL(f) : null
      })),
    [newFiles]
  );

  useEffect(() => {
    return () => {
      offlinePreviews.forEach((p) => { if (p.url) URL.revokeObjectURL(p.url); });
      filePreviews.forEach((p) => { if (p.url) URL.revokeObjectURL(p.url); });
    };
  }, [offlinePreviews, filePreviews]);

  const buildPayload = () => {
    const respEmp = empleados.find((emp) => emp.id === responsableId);
    const respName =
      respEmp?.nombre ||
      (responsableId === session?.user?.id
        ? profile?.nombre
        : initialLev?.responsable_nombre || prefillData?.responsable_nombre) ||
      '';

    return {
      cliente_empresa: clienteEmpresa.trim(),
      cliente_nombre: clienteNombre.trim() || null,
      cliente_telefono: clienteTelefono.trim() || null,
      ubicacion: ubicacion.trim() || null,
      tipo_trabajo: tipoTrabajo.trim() || null,
      medidas: medidas.trim() || null,
      materiales_sugeridos: materialesSugeridos.trim() || null,
      notas: notas.trim() || null,
      responsable_id: responsableId || null,
      responsable_nombre: respName || null,
      fecha_limite: fechaLimite ? dateInputToIso(fechaLimite) : null,
      fotos: savedFotos,
      ...(linkedProyecto?.id
        ? { proyecto_id: String(linkedProyecto.id), estado: 'en_proyecto' }
        : {})
    };
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    if (readOnly) return initialLev;
    if (!initialLev && !canCreateEffective) {
      setError('Tu rol no tiene permiso para crear nuevos levantamientos.');
      return null;
    }
    if (!clienteEmpresa.trim()) {
      setError('El nombre de la empresa o cliente es obligatorio.');
      return null;
    }

    setSaving(true);
    setError('');
    const payload = buildPayload();

    const saveToDevice = async () => {
      const savedLocal = await saveOfflineLevantamiento({
        localId: isOfflineItem ? initialLev.localId : null,
        existingId: !isOfflineItem ? initialLev?.id || null : initialLev?.existingId || null,
        payload,
        newFiles
      });
      setNewFiles([]);
      setOkMsg('Guardado en tu dispositivo sin internet. Se subirá solo cuando recuperes señal.');
      onSaved?.();
      if (e) {
        setTimeout(() => onClose(), 900);
      }
      return savedLocal;
    };

    if (!navigator.onLine || isOfflineItem) {
      try {
        return await saveToDevice();
      } catch (err) {
        setError(err.message || 'No se pudo guardar localmente.');
        return null;
      } finally {
        setSaving(false);
      }
    }

    try {
      const saved = await saveLevantamiento({
        session,
        existingId: initialLev?.id || null,
        payload,
        newFiles
      });

      if (removedFotos.length > 0) {
        await deleteRemovedLevantamientoPhotos(removedFotos, initialLev);
        setRemovedFotos([]);
      }

      let updatedProject = null;
      if (linkedProyecto?.id) {
        updatedProject = await syncLevantamientoPhotosToProject({
          lev: saved,
          proyecto: linkedProyecto
        });
      }

      setNewFiles([]);
      setSavedFotos(Array.isArray(saved.fotos) ? saved.fotos : []);
      onSaved?.(saved, updatedProject);
      if (e) onClose();
      return saved;
    } catch (err) {
      if (isLikelyNetworkError(err)) {
        try {
          return await saveToDevice();
        } catch (localErr) {
          setError(localErr.message || 'Sin conexión y no se pudo guardar localmente.');
          return null;
        }
      }
      setError(err.message || 'No se pudo guardar el levantamiento.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleExportPDF = () => {
    const doc = new jsPDF();
    let y = 20;

    doc.setFontSize(17);
    doc.setFont('helvetica', 'bold');
    doc.text('HOJA DE LEVANTAMIENTO TÉCNICO', 105, y, { align: 'center' });
    y += 12;

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    const lines = [
      ['Cliente / Empresa:', clienteEmpresa || '—'],
      ['Contacto:', clienteNombre || '—'],
      ['Teléfono:', clienteTelefono || '—'],
      ['Ubicación:', ubicacion || '—'],
      ['Trabajo / Pieza:', tipoTrabajo || '—'],
      ['Medidas:', medidas || '—'],
      ['Materiales sugeridos:', materialesSugeridos || '—'],
      ['Responsable:', empleados.find((e) => e.id === responsableId)?.nombre || initialLev?.responsable_nombre || '—'],
      ...(fechaLimite ? [['Fecha límite:', formatDateTimeVE(dateInputToIso(fechaLimite))]] : []),
      ['Fecha:', formatDateTimeVE(initialLev?.created_at || new Date().toISOString())]
    ];

    for (const [label, val] of lines) {
      doc.setFont('helvetica', 'bold');
      doc.text(label, 16, y);
      doc.setFont('helvetica', 'normal');
      const wrapped = doc.splitTextToSize(String(val), 130);
      doc.text(wrapped, 62, y);
      y += Math.max(7, wrapped.length * 5.5 + 1.5);
    }

    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.text('Observaciones y detalles en sitio:', 16, y);
    y += 6;
    doc.setFont('helvetica', 'normal');
    const noteLines = doc.splitTextToSize(notas || 'Sin observaciones adicionales.', 178);
    doc.text(noteLines, 16, y);

    doc.save(`Levantamiento_${(clienteEmpresa || 'Global').replace(/\s+/g, '_')}.pdf`);
  };

  const handleSendToPropuesta = async () => {
    if (!canConvertEffective) return;
    if (!navigator.onLine) {
      setError('Conéctate a internet para enviar esta hoja a Propuestas.');
      return;
    }
    setConverting(true);
    setError('');
    try {
      const current = await handleSave(null);
      if (!current || current.localId) return;
      await convertLevantamientoToPropuesta({
        session,
        lev: current,
        disenadorId: selectedDisenadorId || null
      });
      setOkMsg('Enviado a Propuestas de Diseño.');
      onSaved?.();
      setTimeout(() => {
        onClose();
        navigate('/propuestas');
      }, 650);
    } catch (err) {
      setError(err.message || 'No se pudo enviar a Propuestas.');
    } finally {
      setConverting(false);
    }
  };

  const handleSendToProject = async () => {
    if (!canConvertToJob) return;
    if (!navigator.onLine) {
      setError('Conéctate a internet para crear un proyecto en el Tablero.');
      return;
    }
    setConverting(true);
    setError('');
    try {
      const current = await handleSave(null);
      if (!current || current.localId) return;
      await convertLevantamientoToProject({
        session,
        lev: current,
        columnaDestino: 'Sin Asignar'
      });
      setOkMsg('Trabajo creado.');
      onSaved?.();
      setTimeout(() => {
        onClose();
        navigate('/trabajos');
      }, 650);
    } catch (err) {
      setError(err.message || 'No se pudo crear el proyecto.');
    } finally {
      setConverting(false);
    }
  };

  const handleDelete = async () => {
    if (!initialLev?.id) return;
    setSaving(true);
    try {
      if (isOfflineItem) {
        await deleteOfflineLevantamiento(initialLev.localId);
      } else {
        await deleteLevantamiento({ session, lev: initialLev });
      }
      onSaved?.(null);
      onClose();
    } catch (err) {
      setError(err.message || 'No se pudo eliminar.');
      setSaving(false);
      setConfirmDelete(false);
    }
  };

  const waDigits = (() => {
    let d = String(clienteTelefono || '').replace(/[^0-9]/g, '');
    if (!d) return '';
    if (d.startsWith('0') && d.length === 11) d = `58${d.slice(1)}`;
    else if (d.length === 10 && d.startsWith('4')) d = `58${d}`;
    return d;
  })();

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHead}>
          <h2>{initialLev ? 'Hoja de Levantamiento' : 'Nuevo Levantamiento en Sitio'}</h2>
          <div className={styles.headActions}>
            {clienteEmpresa && (
              <button type="button" className={styles.iconBtn} onClick={handleExportPDF} title="Exportar PDF">
                <Download size={17} />
              </button>
            )}
            {initialLev && (canDeleteEffective || isOfflineItem) && (
              confirmDelete ? (
                <div className={styles.inlineConfirm}>
                  <span>¿Eliminar?</span>
                  <button type="button" className={styles.confirmYes} onClick={handleDelete} disabled={saving}>
                    Sí
                  </button>
                  <button type="button" className={styles.confirmNo} onClick={() => setConfirmDelete(false)}>
                    No
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className={`${styles.iconBtn} ${styles.danger}`}
                  onClick={() => setConfirmDelete(true)}
                  title="Eliminar"
                >
                  <Trash2 size={17} />
                </button>
              )
            )}
            <button type="button" className={styles.iconBtn} onClick={onClose} aria-label="Cerrar">
              <X size={19} />
            </button>
          </div>
        </div>

        <form className={styles.modalBody} onSubmit={handleSave}>
          {(!isOnline || isOfflineItem) && (
            <div className={styles.bannerOk} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', background: 'var(--gold-soft)', borderColor: 'var(--gold-border)', color: 'var(--gold-text)' }}>
              <WifiOff size={15} style={{ flexShrink: 0 }} />
              <span>
                {!isOnline
                  ? 'Modo sin internet: la hoja y sus fotos se guardarán en tu dispositivo y se subirán solas al volver la conexión.'
                  : 'Esta hoja está guardada localmente esperando conexión para subirse.'}
              </span>
            </div>
          )}

          {error && <div className={styles.bannerErr}>{error}</div>}
          {okMsg && <div className={styles.bannerOk}>{okMsg}</div>}

          <fieldset
            disabled={readOnly}
            style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
          >
          <div className={styles.formGrid}>
            <div className={styles.field}>
              <label>Cliente / Empresa *</label>
              <input
                type="text"
                data-title-input="true"
                value={clienteEmpresa}
                onChange={(e) => setClienteEmpresa(e.target.value)}
                required
              />
            </div>

            <div className={styles.field}>
              <label>Tipo de trabajo / pieza</label>
              <input
                type="text"
                data-title-input="true"
                value={tipoTrabajo}
                onChange={(e) => setTipoTrabajo(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label>Medidas tomadas</label>
              <input
                type="text"
                value={medidas}
                onChange={(e) => setMedidas(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label>Ubicación / Fachada</label>
              <input
                type="text"
                value={ubicacion}
                onChange={(e) => setUbicacion(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label>Contacto</label>
              <input
                type="text"
                value={clienteNombre}
                onChange={(e) => setClienteNombre(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label className={styles.labelWithLink}>
                <span>Teléfono</span>
                {waDigits && (
                  <a
                    href={`https://wa.me/${waDigits}`}
                    target="_blank"
                    rel="noreferrer"
                    className={styles.waInlineLink}
                  >
                    <MessageCircle size={12} /> WhatsApp
                  </a>
                )}
              </label>
              <input
                type="tel"
                value={clienteTelefono}
                onChange={(e) => setClienteTelefono(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label>Responsable del levantamiento</label>
              {isAdmin ? (
                <select value={responsableId} onChange={(e) => setResponsableId(e.target.value)}>
                  <option value="">Sin asignar</option>
                  {empleados.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.nombre || emp.email}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={
                    empleados.find((emp) => emp.id === responsableId)?.nombre ||
                    initialLev?.responsable_nombre ||
                    prefillData?.responsable_nombre ||
                    profile?.nombre ||
                    'Asignado'
                  }
                  readOnly
                  disabled
                />
              )}
            </div>

            <div className={styles.field}>
              <label>Fecha límite</label>
              <input
                type="date"
                value={fechaLimite}
                onChange={(e) => setFechaLimite(e.target.value)}
                disabled={!canEditDeadline}
              />
            </div>

            <div className={styles.field}>
              <label>Materiales sugeridos</label>
              <input
                type="text"
                value={materialesSugeridos}
                onChange={(e) => setMaterialesSugeridos(e.target.value)}
              />
            </div>

            <div className={`${styles.field} ${styles.full}`}>
              <label>Observaciones técnicas</label>
              <textarea
                rows={3}
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
              />
            </div>
          </div>
          </fieldset>

          <div className={styles.photoSection}>
            {!readOnly && (
            <div className={styles.photoActions}>
              <button type="button" className={styles.photoBtn} onClick={() => setShowCamera(true)}>
                <Camera size={15} />
                <span>Tomar foto en sitio</span>
              </button>

              <label className={styles.photoBtn}>
                <Upload size={15} />
                <span>Subir fotos / planos</span>
                <input
                  type="file"
                  multiple
                  accept="image/*,application/pdf"
                  onChange={(e) => {
                    const picked = Array.from(e.target.files || []);
                    if (picked.length) setNewFiles((prev) => [...prev, ...picked].slice(0, 10));
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            )}

            {(savedFotos.length > 0 || offlinePreviews.length > 0 || filePreviews.length > 0) && (
              <div className={styles.thumbs}>
                {savedFotos.map((f, idx) => (
                  <div key={`saved-${idx}`} className={styles.savedThumbWrap}>
                    <SignedAttachment file={f} compact />
                    {!readOnly && (
                    <button
                      type="button"
                      className={styles.removeSavedBtn}
                      title="Quitar foto"
                      onClick={() => {
                        setRemovedFotos((prev) => [...prev, f]);
                        setSavedFotos((prev) => prev.filter((_, i) => i !== idx));
                      }}
                    >
                      <X size={12} />
                    </button>
                    )}
                  </div>
                ))}
                {offlinePreviews.map((item, idx) => (
                  <div key={`off-${idx}`} className={styles.pendingThumb} title="Guardada en dispositivo (pendiente de subir)">
                    {item.url && <img src={item.url} alt={item.name} />}
                  </div>
                ))}
                {filePreviews.map((item, idx) => (
                  <div key={`new-${idx}`} className={styles.pendingThumb}>
                    {item.url && <img src={item.url} alt="" />}
                    <button
                      type="button"
                      onClick={() => setNewFiles((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {canConvertEffective && !linkedProyecto && isOnline && !isOfflineItem && (
            <div className={styles.convertCard}>
              <h4>{canConvertToJob ? 'Usar esta hoja en Diseños o Trabajos' : 'Enviar esta hoja a Diseño'}</h4>

              {initialLev?.propuesta_id ? (
                <div className={styles.convertRow}>
                  <button
                    type="button"
                    className={styles.btnConvertProp}
                    onClick={() => {
                      onClose();
                      navigate('/propuestas');
                    }}
                  >
                    <Palette size={15} />
                    <span>Ya enviada a Diseños · Ver</span>
                  </button>
                </div>
              ) : (
                <div className={styles.convertRow}>
                  <select
                    value={selectedDisenadorId}
                    onChange={(e) => setSelectedDisenadorId(e.target.value)}
                  >
                    <option value="">Enviar a Diseños (sin asignar o elige diseñador)</option>
                    {disenadores.map((d) => (
                      <option key={d.id} value={d.id}>
                        Asignar a {d.nombre} ({d.cargaActiva ? `${d.cargaActiva} activos` : 'Libre'})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={styles.btnConvertProp}
                    onClick={handleSendToPropuesta}
                    disabled={saving || converting}
                  >
                    <Palette size={15} />
                    <span>{converting ? 'Enviando...' : 'Enviar a Diseño'}</span>
                  </button>
                </div>
              )}

              {canConvertToJob &&
                (initialLev?.proyecto_id ? (
                  <div className={styles.convertRow}>
                    <button
                      type="button"
                      className={styles.btnConvertProy}
                      onClick={() => {
                        onClose();
                        navigate('/trabajos');
                      }}
                    >
                      <Rocket size={15} />
                      <span>Vinculada a un Trabajo · Ver en Trabajos</span>
                    </button>
                  </div>
                ) : (
                  <div className={styles.convertRow}>
                    <button
                      type="button"
                      className={styles.btnConvertProy}
                      onClick={handleSendToProject}
                      disabled={saving || converting}
                    >
                      <Rocket size={15} />
                      <span>{converting ? 'Creando...' : 'Crear Trabajo'}</span>
                    </button>
                  </div>
                ))}
            </div>
          )}

          <div className={styles.modalFoot}>
            <button type="button" className={styles.btnGhost} onClick={onClose}>
              {readOnly ? 'Cerrar' : 'Cancelar'}
            </button>
            {!readOnly && (
            <button type="submit" className={styles.btnSave} disabled={saving || converting}>
              <Save size={15} />
              <span>{saving ? 'Guardando...' : !isOnline ? 'Guardar sin internet' : 'Guardar hoja'}</span>
            </button>
            )}
          </div>
        </form>
      </div>

      {showCamera && (
        <CameraCaptureModal
          title="Foto del levantamiento"
          onCapture={(file) => setNewFiles((prev) => [...prev, file].slice(0, 10))}
          onClose={() => setShowCamera(false)}
        />
      )}
    </div>
  );
}
