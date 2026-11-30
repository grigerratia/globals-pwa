import { useEffect } from 'react';
import { Send, Paperclip, Mic, Camera, X } from 'lucide-react';
import { SignedAudio, SignedAttachment } from './SignedMedia';
import VoiceNoteRecorder from './VoiceNoteRecorder';
import { formatDateTimeVE } from '../../utils/kanbanRules';
import styles from './PropuestaDetailModal.module.scss';

export default function PropuestaChatPane({
  title,
  room,
  onOpenCamera,
  hiddenOnMobile = false
}) {
  const {
    mensajes,
    userId,
    isClosed,
    chatText,
    setChatText,
    chatFiles,
    setChatFiles,
    showRecorder,
    setShowRecorder,
    chatVoice,
    setChatVoice,
    sendingMsg,
    handleSendChat,
    messagesEndRef
  } = room;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [mensajes.length, messagesEndRef]);

  const hasChatPayload = Boolean(chatText.trim() || chatVoice || chatFiles.length > 0);

  return (
    <section className={`${styles.pane} ${styles.chatPane} ${hiddenOnMobile ? styles.hiddenMobile : ''}`}>
      <div className={styles.desktopPaneTitle}>{title}</div>

      <div className={styles.messagesList}>
        {mensajes.length === 0 ? (
          <div className={styles.emptyHint}>Aún no hay mensajes en esta conversación.</div>
        ) : (
          mensajes.map((m) => {
            if (m.tipo === 'sistema') {
              return (
                <div key={m.id} className={styles.systemPill}>
                  {m.contenido} · {formatDateTimeVE(m.created_at)}
                </div>
              );
            }

            const isMine = m.autor_id === userId;
            const authorName = m.autor?.nombre || (isMine ? 'Tú' : 'Equipo');

            return (
              <div key={m.id} className={`${styles.bubble} ${isMine ? styles.mine : ''}`}>
                <div className={styles.bubbleTop}>
                  <strong>{isMine ? 'Tú' : authorName}</strong>
                  <span>{formatDateTimeVE(m.created_at)}</span>
                </div>

                {m.tipo === 'audio' && m.media_path && (
                  <SignedAudio path={m.media_path} duracionSeg={m.duracion_seg} />
                )}

                {(m.tipo === 'imagen' || m.tipo === 'archivo') && m.media_path && (
                  <SignedAttachment
                    file={{
                      path: m.media_path,
                      nombre: m.media_nombre || 'Archivo',
                      mime: m.media_mime || (m.tipo === 'imagen' ? 'image/jpeg' : 'application/octet-stream')
                    }}
                    compact
                  />
                )}

                {m.contenido && m.tipo !== 'audio' && <p className={styles.bubbleText}>{m.contenido}</p>}

                {m.transcripcion && (
                  <div className={styles.transcript}>“{m.transcripcion}”</div>
                )}
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {!isClosed && (
        <form className={styles.composer} onSubmit={handleSendChat}>
          {showRecorder && (
            <VoiceNoteRecorder
              label="Grabar nota de voz"
              onRecorded={(voice) => setChatVoice(voice)}
              onClear={() => {
                setChatVoice(null);
                setShowRecorder(false);
              }}
              disabled={sendingMsg}
            />
          )}

          {chatFiles.length > 0 && (
            <div className={styles.pendingFiles}>
              {chatFiles.map((f, idx) => (
                <span key={idx} className={styles.filePill}>
                  {f.name.slice(0, 22)}
                  <button type="button" onClick={() => setChatFiles((p) => p.filter((_, i) => i !== idx))}>
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className={styles.composerRow}>
            <label className={styles.attachBtn} title="Adjuntar archivo">
              <Paperclip size={18} />
              <input
                type="file"
                multiple
                accept="image/*,application/pdf"
                onChange={(e) => {
                  const picked = Array.from(e.target.files || []);
                  if (picked.length) setChatFiles((prev) => [...prev, ...picked].slice(0, 5));
                  e.target.value = '';
                }}
              />
            </label>

            <button
              type="button"
              className={styles.attachBtn}
              title="Tomar foto"
              onClick={onOpenCamera}
              disabled={sendingMsg}
            >
              <Camera size={18} />
            </button>

            <input
              type="text"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Escribe un mensaje..."
              disabled={sendingMsg}
            />

            {hasChatPayload ? (
              <button type="submit" className={styles.primaryCircleBtn} disabled={sendingMsg} title="Enviar">
                <Send size={17} />
              </button>
            ) : (
              <button
                type="button"
                className={styles.primaryCircleBtn}
                onClick={() => setShowRecorder((v) => !v)}
                title="Nota de voz"
              >
                <Mic size={18} />
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
