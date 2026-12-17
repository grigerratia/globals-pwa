import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Info,
  MoreVertical,
  Trash2,
  Check,
  RotateCcw,
  Rocket,
  User,
  Clock,
  Calendar,
  MapPin,
  Phone,
  Ruler,
  MessageSquare,
  Layers,
  X,
  XCircle,
  Eye,
  ExternalLink,
  Pencil,
  Flame
} from 'lucide-react';
import { SignedAudio, SignedAttachment } from './SignedMedia';
import VoiceNoteRecorder from './VoiceNoteRecorder';
import CameraCaptureModal from '../Common/CameraCaptureModal';
import PropuestaChatPane from './PropuestaChatPane';
import { formatDateTimeVE } from '../../utils/kanbanRules';
import { formatDatePartsVE } from './usePropuestaRoom';
import styles from './PropuestaDetailModal.module.scss';

function formatLocalDateParts(localStr) {
  if (!localStr) return null;
  const d = new Date(localStr);
  if (isNaN(d.getTime())) return null;
  return {
    date: d.toLocaleDateString('es-VE', { day: 'numeric', month: 'short', year: 'numeric' }),
    time: d.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', hour12: true })
  };
}

export default function RequesterPropuestaModal({
  room,
  initialOpenAssign = false,
  disenadores = [],
  onClose
}) {
  const navigate = useNavigate();
  const {
    propuesta,
    mensajes,
    versiones,
    est,
    isClosed,
    isApprover,
    canReassign,
    canConvertToJob,
    canDelete,
    error,
    setError,
    // Revisión
    changesVersionId,
    setChangesVersionId,
    changesComment,
    setChangesComment,
    changesVoice,
    setChangesVoice,
    reviewingId,
    handleQuickApprove,
    handleSubmitChanges,
    // Editor
    isEditing,
    setIsEditing,
    editEmpresa,
    setEditEmpresa,
    editTitulo,
    setEditTitulo,
    editFecha,
    setEditFecha,
    editUrgente,
    setEditUrgente,
    editDesc,
    setEditDesc,
    editMedidas,
    setEditMedidas,
    savingEdit,
    startEditing,
    handleSaveEdit,
    // Acciones
    actionLoading,
    handleReassignDesigner,
    handleMarkState,
    handleConvertToProject,
    handleDelete,
    setChatFiles
  } = room;

  const hasPendingReview = versiones.some((v) => v.estado_revision === 'pendiente');
  const [mobileTab, setMobileTab] = useState(
    hasPendingReview || ['aprobado_interno', 'presentado_cliente', 'convertido_proyecto'].includes(propuesta.estado)
      ? 'versiones'
      : 'chat'
  );
  const [showInfo, setShowInfo] = useState(false);
  const [showAssignPanel, setShowAssignPanel] = useState(Boolean(initialOpenAssign));
  const [showMenu, setShowMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [showConvertForm, setShowConvertForm] = useState(false);
  const [convertForm, setConvertForm] = useState({
    cliente_contacto: '',
    cliente_telefono: '',
    ubicacion: '',
    medidas: '',
    materiales_sugeridos: '',
    fecha_entrega: ''
  });
  const [convertError, setConvertError] = useState('');
  const editDateRef = useRef(null);
  const editDateParts = formatLocalDateParts(editFecha);

  const openConvertToJobFlow = () => {
    const hoja = propuesta.hoja_levantamiento || {};
    const initial = {
      cliente_contacto: propuesta.cliente_contacto || '',
      cliente_telefono: propuesta.cliente_telefono || '',
      ubicacion: propuesta.ubicacion || '',
      medidas: hoja.medidas || '',
      materiales_sugeridos: hoja.materiales_sugeridos || '',
      fecha_entrega: ''
    };
    const missingAny =
      !initial.cliente_contacto.trim() ||
      !initial.cliente_telefono.trim() ||
      !initial.ubicacion.trim() ||
      !initial.medidas.trim() ||
      !initial.materiales_sugeridos.trim();

    if (!missingAny) {
      handleConvertToProject(initial);
      return;
    }

    setConvertForm(initial);
    setConvertError('');
    setShowConvertForm(true);
  };

  const submitConvertForm = async (e) => {
    e.preventDefault();
    if (!convertForm.cliente_contacto.trim()) {
      setConvertError('Indica el nombre de la persona de contacto.');
      return;
    }
    if (!convertForm.cliente_telefono.trim()) {
      setConvertError('Indica el teléfono o WhatsApp del cliente.');
      return;
    }
    setConvertError('');
    const ok = await handleConvertToProject(convertForm);
    if (ok) setShowConvertForm(false);
  };

  const openEditDatePicker = () => {
    const el = editDateRef.current;
    if (!el) return;
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
        return;
      } catch {
        // Fallback
      }
    }
    el.focus();
    el.click();
  };

  const lev = propuesta.hoja_levantamiento || {};
  const refs = Array.isArray(propuesta.archivos_referencia) ? propuesta.archivos_referencia : [];
  const hasMenuOptions = ((isApprover || canReassign) && !isClosed) || canDelete;

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        {/* Header del Solicitante / Comercial */}
        <header className={styles.header}>
          <button type="button" className={styles.iconBtn} onClick={onClose} title="Volver">
            <ArrowLeft size={21} />
          </button>

          <div className={styles.headerTitleWrap}>
            <h2>{propuesta.cliente_empresa}</h2>
            <div className={styles.headerSub}>
              <span className={styles.statusInline} style={{ color: est.color }}>
                {est.label}
              </span>
              <span className={styles.subSep}>·</span>
              <span className={styles.subTitle}>{propuesta.titulo}</span>
              <span className={styles.subSep}>·</span>
              {canReassign && !isClosed ? (
                <button
                  type="button"
                  className={`${styles.inlineAssignBtn} ${!propuesta.disenador_id ? styles.unassigned : ''}`}
                  onClick={() => setShowAssignPanel((v) => !v)}
                >
                  <User size={12} />
                  <span>{propuesta.disenador?.nombre || 'Asignar diseñador'}</span>
                </button>
              ) : (
                <span className={styles.subMeta}>
                  {propuesta.disenador?.nombre || 'Sin asignar'}
                </span>
              )}
              {lev.medidas && (
                <>
                  <span className={styles.subSep}>·</span>
                  <span className={styles.subMeta}>
                    <Ruler size={12} /> {lev.medidas}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className={styles.headerRight}>
            <button
              type="button"
              className={`${styles.iconBtn} ${showInfo ? styles.activeIcon : ''}`}
              onClick={() => {
                setShowInfo((v) => !v);
                if (showInfo) setIsEditing(false);
              }}
              title="Brief, medidas y fotos"
            >
              <Info size={19} />
              {refs.length > 0 && <span className={styles.dotCount}>{refs.length}</span>}
            </button>

            {hasMenuOptions && (
              <>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={() => setShowMenu((v) => !v)}
                  title="Opciones"
                >
                  <MoreVertical size={19} />
                </button>

                {showMenu && (
                  <>
                    <div className={styles.menuBackdrop} onClick={() => setShowMenu(false)} />
                    <div className={styles.menuDropdown}>
                      {isApprover && !isClosed && (
                        <>
                          <button
                            type="button"
                            className={styles.menuItem}
                            onClick={() => {
                              setShowMenu(false);
                              setShowInfo(true);
                              startEditing();
                            }}
                          >
                            <Pencil size={15} /> Editar brief / plazo
                          </button>

                          {propuesta.estado === 'aprobado_interno' && (
                            <button
                              type="button"
                              className={styles.menuItem}
                              onClick={() => {
                                setShowMenu(false);
                                handleMarkState('presentado_cliente', 'Marcó propuesta presentada al cliente');
                              }}
                              disabled={actionLoading}
                            >
                              <Eye size={15} /> Presentada al cliente
                            </button>
                          )}

                          <button
                            type="button"
                            className={styles.menuItem}
                            onClick={() => {
                              setShowMenu(false);
                              handleMarkState('rechazado_cliente', 'Marcó propuesta no aprobada');
                            }}
                            disabled={actionLoading}
                          >
                            <XCircle size={15} /> Cliente no aprobó
                          </button>
                        </>
                      )}

                      {canReassign && !isClosed && (
                        <button
                          type="button"
                          className={styles.menuItem}
                          onClick={() => {
                            setShowMenu(false);
                            setShowAssignPanel(true);
                          }}
                        >
                          <User size={15} /> {propuesta.disenador_id ? 'Cambiar diseñador' : 'Asignar diseñador'}
                        </button>
                      )}

                      {canDelete && (
                        <>
                          {(isApprover || canReassign) && !isClosed && <div className={styles.menuDivider} />}
                          {!confirmDelete ? (
                            <button
                              type="button"
                              className={`${styles.menuItem} ${styles.danger}`}
                              onClick={() => setConfirmDelete(true)}
                              disabled={actionLoading}
                            >
                              <Trash2 size={15} /> Eliminar propuesta
                            </button>
                          ) : (
                            <div className={styles.menuConfirm}>
                              <span>¿Eliminar?</span>
                              <button
                                type="button"
                                className={styles.menuConfirmYes}
                                onClick={() => {
                                  setShowMenu(false);
                                  setConfirmDelete(false);
                                  handleDelete();
                                }}
                                disabled={actionLoading}
                              >
                                Sí
                              </button>
                              <button
                                type="button"
                                className={styles.menuConfirmNo}
                                onClick={() => setConfirmDelete(false)}
                              >
                                No
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </header>

        {/* Panel selector de diseñador con carga actual */}
        {showAssignPanel && canReassign && !isClosed && (
          <div className={styles.assignPanel}>
            <div className={styles.assignPanelHead}>
              <span>Elige un diseñador (carga activa)</span>
              <button type="button" onClick={() => setShowAssignPanel(false)}>
                <X size={16} />
              </button>
            </div>
            {disenadores.length === 0 ? (
              <div className={styles.emptyHint} style={{ padding: '0.5rem 0' }}>
                No hay diseñadores registrados en Equipo todavía.
              </div>
            ) : (
              <div className={styles.assignList}>
                {disenadores.map((d) => {
                  const isCurrent = d.id === propuesta.disenador_id;
                  const carga = d.cargaActiva || 0;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      className={`${styles.assignOption} ${isCurrent ? styles.current : ''}`}
                      onClick={async () => {
                        await handleReassignDesigner(d.id);
                        setShowAssignPanel(false);
                      }}
                      disabled={actionLoading}
                    >
                      <span>{d.nombre}</span>
                      <span className={`${styles.loadTag} ${carga === 0 ? styles.free : ''}`}>
                        {carga === 0 ? 'Libre' : `${carga} activa${carga > 1 ? 's' : ''}`}
                      </span>
                    </button>
                  );
                })}
                {propuesta.disenador_id && (
                  <button
                    type="button"
                    className={styles.assignOption}
                    onClick={async () => {
                      await handleReassignDesigner(null);
                      setShowAssignPanel(false);
                    }}
                    disabled={actionLoading}
                  >
                    Quitar asignación
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Drawer de Brief y Edición */}
        {showInfo && (
          <div className={styles.infoDrawer}>
            {isEditing ? (
              <form className={styles.editForm} onSubmit={handleSaveEdit}>
                <input
                  type="text"
                  data-title-input="true"
                  value={editEmpresa}
                  onChange={(e) => setEditEmpresa(e.target.value)}
                  placeholder="Cliente / Empresa"
                  disabled={savingEdit}
                />
                <input
                  type="text"
                  data-title-input="true"
                  value={editTitulo}
                  onChange={(e) => setEditTitulo(e.target.value)}
                  placeholder="Trabajo a diseñar"
                  disabled={savingEdit}
                />
                <input
                  type="text"
                  value={editMedidas}
                  onChange={(e) => setEditMedidas(e.target.value)}
                  placeholder="Medidas aproximadas (ej. 2.40m x 1.20m)"
                  disabled={savingEdit}
                />
                <textarea
                  rows={2}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  placeholder="Indicaciones o notas..."
                  disabled={savingEdit}
                />
                <div className={styles.editScheduleRow}>
                  {!editUrgente && (
                    <div className={styles.editDatePicker} onClick={openEditDatePicker}>
                      <Calendar size={15} />
                      {editDateParts ? (
                        <div className={styles.editDateStacked}>
                          <span>{editDateParts.date}</span>
                          <strong>{editDateParts.time}</strong>
                        </div>
                      ) : (
                        <span className={styles.editDatePlaceholder}>Seleccionar fecha y hora</span>
                      )}
                      <input
                        ref={editDateRef}
                        type="datetime-local"
                        className={styles.editNativeDate}
                        value={editFecha}
                        onChange={(e) => setEditFecha(e.target.value)}
                        disabled={savingEdit}
                        aria-label="Fecha y hora límite"
                      />
                    </div>
                  )}
                  <button
                    type="button"
                    className={`${styles.editUrgentBtn} ${editUrgente ? styles.urgentActive : ''}`}
                    onClick={() => setEditUrgente((u) => !u)}
                    disabled={savingEdit}
                  >
                    <Flame size={14} />
                    <span>{editUrgente ? 'Urgente · Carácter de urgencia' : 'Urgente'}</span>
                  </button>
                </div>
                <div className={styles.uploadActions}>
                  <button type="button" className={styles.btnGhost} onClick={() => setIsEditing(false)} disabled={savingEdit}>
                    Cancelar
                  </button>
                  <button type="submit" className={styles.btnPrimary} disabled={savingEdit}>
                    {savingEdit ? 'Guardando...' : 'Guardar'}
                  </button>
                </div>
              </form>
            ) : (
              <>
                {propuesta.descripcion && <p className={styles.infoText}>{propuesta.descripcion}</p>}
                <div className={styles.infoChips}>
                  {propuesta.fecha_limite && (
                    <span className={styles.infoChip}>
                      <Clock size={13} /> {formatDateTimeVE(propuesta.fecha_limite)}
                    </span>
                  )}
                  {lev.medidas && (
                    <span className={styles.infoChip}>
                      <Ruler size={13} /> {lev.medidas}
                    </span>
                  )}
                  {propuesta.cliente_telefono && (
                    <span className={styles.infoChip}>
                      <Phone size={13} /> {propuesta.cliente_telefono}
                    </span>
                  )}
                  {propuesta.ubicacion && (
                    <span className={styles.infoChip}>
                      <MapPin size={13} /> {propuesta.ubicacion}
                    </span>
                  )}
                  {isApprover && !isClosed && (
                    <button type="button" className={`${styles.infoChip} ${styles.clickableChip}`} onClick={startEditing}>
                      <Pencil size={12} /> Editar brief
                    </button>
                  )}
                </div>
                {refs.length > 0 && (
                  <div className={styles.refsRow}>
                    {refs.map((f, idx) => (
                      <SignedAttachment key={idx} file={f} compact />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {error && (
          <div className={styles.errorBanner}>
            <span>{error}</span>
            <button type="button" onClick={() => setError('')}>
              <X size={15} />
            </button>
          </div>
        )}

        {/* Pestañas móvil */}
        <div className={styles.mobileTabs}>
          <button
            type="button"
            className={`${styles.mobileTab} ${mobileTab === 'versiones' ? styles.active : ''}`}
            onClick={() => setMobileTab('versiones')}
          >
            <Layers size={16} />
            <span>Entregas</span>
            <span className={`${styles.tabPill} ${hasPendingReview ? styles.alert : ''}`}>
              {versiones.length}
            </span>
          </button>
          <button
            type="button"
            className={`${styles.mobileTab} ${mobileTab === 'chat' ? styles.active : ''}`}
            onClick={() => setMobileTab('chat')}
          >
            <MessageSquare size={16} />
            <span>Chat con Diseñador</span>
            <span className={styles.tabPill}>{mensajes.length}</span>
          </button>
        </div>

        <div className={styles.workspace}>
          {/* Izquierda: Entregas, Aprobación y Pase a Producción */}
          <section className={`${styles.pane} ${styles.versionsPane} ${mobileTab !== 'versiones' ? styles.hiddenMobile : ''}`}>
            <div className={styles.desktopPaneTitle}>Entregas recibidas y aprobación ({versiones.length})</div>

            <div className={styles.versionsScroll}>
              {canConvertToJob &&
                propuesta.estado === 'convertido_proyecto' &&
                (propuesta.proyecto_convertido_id || propuesta.proyecto_id) && (
                <div className={styles.actionCardGreen}>
                  <div className={styles.actionCardHead}>
                    <div className={styles.actionCardTitle}>
                      <Rocket size={16} /> En producción
                    </div>
                    <button
                      type="button"
                      className={styles.btnGreen}
                      onClick={() => {
                        onClose();
                        navigate('/trabajos');
                      }}
                    >
                      <ExternalLink size={14} /> Ver en Trabajos
                    </button>
                  </div>
                </div>
              )}

              {canConvertToJob &&
                ['aprobado_interno', 'presentado_cliente', 'rechazado_cliente'].includes(propuesta.estado) &&
                !propuesta.proyecto_convertido_id &&
                !propuesta.proyecto_id && (
                  <div className={styles.actionCardGreen}>
                    <div className={styles.actionCardHead}>
                      <div className={styles.actionCardTitle}>
                        <Rocket size={16} />
                        {propuesta.estado === 'rechazado_cliente'
                          ? '¿El cliente aprobó después?'
                          : 'Aprobado por cliente'}
                      </div>
                      {!showConvertForm && (
                        <button
                          type="button"
                          className={styles.btnGreen}
                          onClick={openConvertToJobFlow}
                          disabled={actionLoading}
                        >
                          <Rocket size={14} />
                          <span>{actionLoading ? 'Creando...' : 'Pasar a Trabajo'}</span>
                        </button>
                      )}
                    </div>

                    {showConvertForm && (
                      <form className={styles.convertForm} onSubmit={submitConvertForm}>
                        <p className={styles.convertHint}>
                          Completa los datos que faltan para crear el trabajo en producción:
                        </p>
                        {convertError && <div className={styles.convertErr}>{convertError}</div>}

                        <div className={styles.convertGrid}>
                          <label className={styles.convertField}>
                            <span>Contacto del cliente *</span>
                            <input
                              type="text"
                              value={convertForm.cliente_contacto}
                              onChange={(e) =>
                                setConvertForm((prev) => ({ ...prev, cliente_contacto: e.target.value }))
                              }
                              placeholder="Ej: Juan Pérez"
                              disabled={actionLoading}
                              required
                            />
                          </label>

                          <label className={styles.convertField}>
                            <span>Teléfono / WhatsApp *</span>
                            <input
                              type="tel"
                              value={convertForm.cliente_telefono}
                              onChange={(e) =>
                                setConvertForm((prev) => ({ ...prev, cliente_telefono: e.target.value }))
                              }
                              placeholder="Ej: 04141234567"
                              disabled={actionLoading}
                              required
                            />
                          </label>

                          <label className={styles.convertField}>
                            <span>Ubicación</span>
                            <input
                              type="text"
                              value={convertForm.ubicacion}
                              onChange={(e) =>
                                setConvertForm((prev) => ({ ...prev, ubicacion: e.target.value }))
                              }
                              placeholder="Dirección o referencia"
                              disabled={actionLoading}
                            />
                          </label>

                          <label className={styles.convertField}>
                            <span>Medidas</span>
                            <input
                              type="text"
                              value={convertForm.medidas}
                              onChange={(e) =>
                                setConvertForm((prev) => ({ ...prev, medidas: e.target.value }))
                              }
                              placeholder="Ej: 2.40m x 1.20m"
                              disabled={actionLoading}
                            />
                          </label>

                          <label className={styles.convertField}>
                            <span>Materiales sugeridos</span>
                            <input
                              type="text"
                              value={convertForm.materiales_sugeridos}
                              onChange={(e) =>
                                setConvertForm((prev) => ({ ...prev, materiales_sugeridos: e.target.value }))
                              }
                              placeholder="Separados por coma (opcional)"
                              disabled={actionLoading}
                            />
                          </label>

                          <label className={styles.convertField}>
                            <span>Fecha de entrega</span>
                            <input
                              type="date"
                              value={convertForm.fecha_entrega}
                              onChange={(e) =>
                                setConvertForm((prev) => ({ ...prev, fecha_entrega: e.target.value }))
                              }
                              disabled={actionLoading}
                            />
                          </label>
                        </div>

                        <div className={styles.uploadActions}>
                          <button
                            type="button"
                            className={styles.btnGhost}
                            onClick={() => setShowConvertForm(false)}
                            disabled={actionLoading}
                          >
                            Cancelar
                          </button>
                          <button type="submit" className={styles.btnGreen} disabled={actionLoading}>
                            <Rocket size={14} />
                            <span>{actionLoading ? 'Creando trabajo...' : 'Crear trabajo'}</span>
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

              {versiones.length === 0 ? (
                <div className={styles.emptyHint}>
                  El diseñador aún no ha enviado entregas. Puedes enviarle detalles o audios por el chat.
                </div>
              ) : (
                versiones.map((ver) => {
                  const files = Array.isArray(ver.archivos) ? ver.archivos : [];
                  const isChangesOpen = changesVersionId === ver.id;
                  const verTime = formatDatePartsVE(ver.created_at);

                  return (
                    <div key={ver.id} className={styles.versionCard}>
                      <div className={styles.versionHead}>
                        <div className={styles.versionTitleRow}>
                          <span className={styles.versionTag}>Entrega v{ver.version_num}</span>
                          <span className={`${styles.revText} ${styles[ver.estado_revision] || ''}`}>
                            {ver.estado_revision === 'aprobado'
                              ? 'Aprobado'
                              : ver.estado_revision === 'cambios_solicitados'
                              ? 'Cambios pedidos'
                              : 'Por revisar'}
                          </span>
                        </div>
                        <div className={styles.dateBlock}>
                          <span className={styles.dateTop}>{verTime.date}</span>
                          <span className={styles.dateBottom}>{verTime.time}</span>
                        </div>
                      </div>

                      <div className={styles.deliveryGrid}>
                        {files.map((f, idx) => (
                          <SignedAttachment key={idx} file={f} large={files.length === 1} />
                        ))}
                      </div>

                      {ver.notas_disenador && <p className={styles.bubbleText}>{ver.notas_disenador}</p>}

                      {isApprover && ver.estado_revision === 'pendiente' && !isClosed && (
                        <>
                          {!isChangesOpen ? (
                            <div className={styles.reviewBtns}>
                              <button
                                type="button"
                                className={styles.btnApprove}
                                onClick={() => handleQuickApprove(ver)}
                                disabled={reviewingId === ver.id}
                              >
                                <Check size={16} />
                                <span>{reviewingId === ver.id ? '...' : 'Aprobar diseño'}</span>
                              </button>
                              <button
                                type="button"
                                className={styles.btnChanges}
                                onClick={() => setChangesVersionId(ver.id)}
                                disabled={reviewingId === ver.id}
                              >
                                <RotateCcw size={15} />
                                <span>Pedir cambios</span>
                              </button>
                            </div>
                          ) : (
                            <div className={styles.changesForm}>
                              <textarea
                                rows={2}
                                value={changesComment}
                                onChange={(e) => setChangesComment(e.target.value)}
                                placeholder="Indica qué ajustes necesita el diseñador..."
                              />
                              <VoiceNoteRecorder
                                label="O graba un audio con los cambios"
                                value={changesVoice}
                                onChange={setChangesVoice}
                                disabled={reviewingId === ver.id}
                              />
                              <div className={styles.uploadActions}>
                                <button
                                  type="button"
                                  className={styles.btnGhost}
                                  onClick={() => {
                                    setChangesVersionId(null);
                                    setChangesComment('');
                                    setChangesVoice(null);
                                  }}
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  className={styles.btnPrimary}
                                  onClick={() => handleSubmitChanges(ver)}
                                  disabled={reviewingId === ver.id}
                                >
                                  {reviewingId === ver.id ? 'Enviando...' : 'Enviar cambios'}
                                </button>
                              </div>
                            </div>
                          )}
                        </>
                      )}

                      {(ver.comentario_revision || ver.audio_revision_path) && (
                        <div className={styles.feedbackBox}>
                          <strong>Tu revisión:</strong>
                          {ver.comentario_revision && <span>{ver.comentario_revision}</span>}
                          {ver.audio_revision_path && <SignedAudio path={ver.audio_revision_path} />}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Derecha: Chat con el diseñador */}
          <PropuestaChatPane
            title="Chat con el diseñador"
            room={room}
            onOpenCamera={() => setCameraOpen(true)}
            hiddenOnMobile={mobileTab !== 'chat'}
          />
        </div>
      </div>

      {cameraOpen && (
        <CameraCaptureModal
          title="Foto para el diseñador"
          onCapture={(capturedFile) => setChatFiles((prev) => [...prev, capturedFile].slice(0, 5))}
          onClose={() => setCameraOpen(false)}
        />
      )}
    </div>
  );
}
