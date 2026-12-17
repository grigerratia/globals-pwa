import { useState } from 'react';
import {
  ArrowLeft,
  Upload,
  Camera,
  Clock,
  Ruler,
  Flame,
  AlertTriangle,
  MessageSquare,
  Layers,
  X,
  CheckCircle2,
  MapPin,
  User
} from 'lucide-react';
import { SignedAudio, SignedAttachment } from './SignedMedia';
import CameraCaptureModal from '../Common/CameraCaptureModal';
import PropuestaChatPane from './PropuestaChatPane';
import { formatDateTimeVE } from '../../utils/kanbanRules';
import { formatDatePartsVE } from './usePropuestaRoom';
import styles from './PropuestaDetailModal.module.scss';

export default function DesignerPropuestaModal({ room, disenadores = [], onClose }) {
  const {
    propuesta,
    mensajes,
    versiones,
    est,
    isClosed,
    canReassign,
    actionLoading,
    handleReassignDesigner,
    error,
    setError,
    versionFiles,
    setVersionFiles,
    versionNotes,
    setVersionNotes,
    uploadingVersion,
    handleUploadVersion,
    setChatFiles
  } = room;

  const [mobileTab, setMobileTab] = useState('trabajo');
  const [showUploadForm, setShowUploadForm] = useState(
    propuesta.estado === 'en_diseno' || propuesta.estado === 'cambios_solicitados'
  );
  const [cameraTarget, setCameraTarget] = useState(null);
  const [showDelegatePanel, setShowDelegatePanel] = useState(false);

  const lev = propuesta.hoja_levantamiento || {};
  const refs = Array.isArray(propuesta.archivos_referencia) ? propuesta.archivos_referencia : [];
  const latestChangesVersion = versiones.find((v) => v.estado_revision === 'cambios_solicitados');
  const initialVoiceMsg = mensajes.find(
    (m) => m.tipo === 'audio' && m.media_path && m.contenido === 'Indicaciones iniciales por nota de voz'
  );

  const onSubmitVersion = async (e) => {
    const ok = await handleUploadVersion(e);
    if (ok) setShowUploadForm(false);
  };

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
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
            </div>
          </div>

          <div className={styles.headerRight}>
            {canReassign && !isClosed && (
              <button
                type="button"
                className={styles.inlineAssignBtn}
                onClick={() => setShowDelegatePanel((v) => !v)}
                title="Delegar este diseño a otro diseñador"
              >
                <User size={13} />
                <span>Delegar</span>
              </button>
            )}
            {propuesta.prioridad === 'urgente' && (
              <span className={styles.urgentText}>
                <Flame size={14} /> Urgente
              </span>
            )}
          </div>
        </header>

        {showDelegatePanel && canReassign && !isClosed && (
          <div className={styles.assignPanel}>
            <div className={styles.assignPanelHead}>
              <span>Delegar diseño a otro diseñador</span>
              <button type="button" onClick={() => setShowDelegatePanel(false)}>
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
                        setShowDelegatePanel(false);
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
              </div>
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

        {/* Alerta prioritaria si le pidieron cambios */}
        {propuesta.estado === 'cambios_solicitados' && latestChangesVersion && (
          <div className={styles.changesAlertBanner}>
            <div className={styles.changesAlertHead}>
              <AlertTriangle size={16} />
              <strong>Cambios solicitados en v{latestChangesVersion.version_num}</strong>
            </div>
            {latestChangesVersion.comentario_revision && (
              <p>{latestChangesVersion.comentario_revision}</p>
            )}
            {latestChangesVersion.audio_revision_path && (
              <SignedAudio path={latestChangesVersion.audio_revision_path} />
            )}
          </div>
        )}

        {/* Pestañas en móvil */}
        <div className={styles.mobileTabs}>
          <button
            type="button"
            className={`${styles.mobileTab} ${mobileTab === 'trabajo' ? styles.active : ''}`}
            onClick={() => setMobileTab('trabajo')}
          >
            <Layers size={16} />
            <span>Encargo y Entregas</span>
            <span className={styles.tabPill}>{versiones.length}</span>
          </button>
          <button
            type="button"
            className={`${styles.mobileTab} ${mobileTab === 'chat' ? styles.active : ''}`}
            onClick={() => setMobileTab('chat')}
          >
            <MessageSquare size={16} />
            <span>Chat con Solicitante</span>
            <span className={styles.tabPill}>{mensajes.length}</span>
          </button>
        </div>

        <div className={styles.workspace}>
          {/* Izquierda: Brief completo + Subida de entregas */}
          <section className={`${styles.pane} ${styles.versionsPane} ${mobileTab !== 'trabajo' ? styles.hiddenMobile : ''}`}>
            <div className={styles.desktopPaneTitle}>Brief del encargo y mis entregas</div>

            <div className={styles.versionsScroll}>
              {/* Tarjeta del Brief siempre visible para el diseñador */}
              <div className={styles.briefCard}>
                <div className={styles.briefMetaRow}>
                  {propuesta.fecha_limite && (
                    <span className={styles.infoChip}>
                      <Clock size={13} /> Entrega: {formatDateTimeVE(propuesta.fecha_limite)}
                    </span>
                  )}
                  {lev.medidas && (
                    <span className={styles.infoChipHighlight}>
                      <Ruler size={13} /> Medidas: {lev.medidas}
                    </span>
                  )}
                  {propuesta.ubicacion && (
                    <span className={styles.infoChip}>
                      <MapPin size={13} /> {propuesta.ubicacion}
                    </span>
                  )}
                </div>

                {propuesta.descripcion && (
                  <p className={styles.infoText}>{propuesta.descripcion}</p>
                )}

                {lev.materiales_sugeridos && (
                  <p className={styles.briefSubLine}>
                    <strong>Materiales sugeridos:</strong> {lev.materiales_sugeridos}
                  </p>
                )}

                {initialVoiceMsg && (
                  <div className={styles.briefVoiceBox}>
                    <span>Indicaciones por voz del solicitante</span>
                    <SignedAudio path={initialVoiceMsg.media_path} duracionSeg={initialVoiceMsg.duracion_seg} />
                  </div>
                )}

                {refs.length > 0 && (
                  <div className={styles.briefRefsWrap}>
                    <span className={styles.briefRefsLabel}>Referencias ({refs.length})</span>
                    <div className={styles.refsRow}>
                      {refs.map((f, idx) => (
                        <SignedAttachment key={idx} file={f} compact />
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Subir nueva versión */}
              {!isClosed && (
                <>
                  {!showUploadForm ? (
                    <button
                      type="button"
                      className={styles.btnUploadTrigger}
                      onClick={() => setShowUploadForm(true)}
                    >
                      <Upload size={17} />
                      <span>Enviar entrega v{versiones.length + 1}</span>
                    </button>
                  ) : (
                    <form className={styles.uploadForm} onSubmit={onSubmitVersion}>
                      <div className={styles.uploadHeaderRow}>
                        <strong>Nueva entrega v{versiones.length + 1}</strong>
                        <button type="button" className={styles.btnGhost} onClick={() => setShowUploadForm(false)}>
                          Ocultar
                        </button>
                      </div>

                      <div className={styles.uploadPickersRow}>
                        <label className={styles.uploadPicker}>
                          <Upload size={16} />
                          <span>
                            {versionFiles.length > 0
                              ? `${versionFiles.length} archivo(s) listos`
                              : 'Elegir diseño (JPG, PNG, PDF)'}
                          </span>
                          <input
                            type="file"
                            multiple
                            accept="image/*,application/pdf"
                            onChange={(e) => {
                              const picked = Array.from(e.target.files || []);
                              if (picked.length) setVersionFiles((p) => [...p, ...picked].slice(0, 8));
                              e.target.value = '';
                            }}
                            disabled={uploadingVersion}
                          />
                        </label>

                        <button
                          type="button"
                          className={styles.cameraOutlineBtn}
                          onClick={() => setCameraTarget('version')}
                          disabled={uploadingVersion}
                        >
                          <Camera size={16} />
                          <span>Cámara</span>
                        </button>
                      </div>

                      {versionFiles.length > 0 && (
                        <div className={styles.pendingFiles}>
                          {versionFiles.map((f, idx) => (
                            <span key={idx} className={styles.filePill}>
                              {f.name.slice(0, 22)}
                              <button type="button" onClick={() => setVersionFiles((p) => p.filter((_, i) => i !== idx))}>
                                <X size={12} />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      <textarea
                        rows={2}
                        value={versionNotes}
                        onChange={(e) => setVersionNotes(e.target.value)}
                        placeholder="Nota para el solicitante (opcional)..."
                        disabled={uploadingVersion}
                      />

                      <div className={styles.uploadActions}>
                        <button
                          type="submit"
                          className={styles.btnPrimary}
                          disabled={uploadingVersion || versionFiles.length === 0}
                        >
                          <Upload size={15} />
                          <span>{uploadingVersion ? 'Enviando...' : 'Enviar para revisión'}</span>
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}

              {/* Historial de entregas enviadas */}
              {versiones.length === 0 ? (
                <div className={styles.emptyHint}>Todavía no has enviado entregas para esta propuesta.</div>
              ) : (
                versiones.map((ver) => {
                  const files = Array.isArray(ver.archivos) ? ver.archivos : [];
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
                              : 'En revisión'}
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

                      {ver.estado_revision === 'aprobado' && (
                        <div className={styles.approvedNote}>
                          <CheckCircle2 size={15} />
                          <span>Esta versión fue aprobada.</span>
                        </div>
                      )}

                      {(ver.comentario_revision || ver.audio_revision_path) && (
                        <div className={styles.feedbackBox}>
                          <strong>Observaciones recibidas:</strong>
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

          {/* Derecha: Chat directo con el solicitante */}
          <PropuestaChatPane
            title="Chat con el solicitante"
            room={room}
            onOpenCamera={() => setCameraTarget('chat')}
            hiddenOnMobile={mobileTab !== 'chat'}
          />
        </div>
      </div>

      {cameraTarget && (
        <CameraCaptureModal
          title={cameraTarget === 'chat' ? 'Foto para el chat' : 'Foto de entrega'}
          onCapture={(capturedFile) => {
            if (cameraTarget === 'chat') {
              setChatFiles((prev) => [...prev, capturedFile].slice(0, 5));
            } else {
              setVersionFiles((prev) => [...prev, capturedFile].slice(0, 8));
            }
          }}
          onClose={() => setCameraTarget(null)}
        />
      )}
    </div>
  );
}
