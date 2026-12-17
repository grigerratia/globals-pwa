import { useState } from 'react';
import { supabase } from '../../supabase';
import { useSeasonalTheme } from '../../context/SeasonalThemeContext';
import { buildSeasonBackground, getSeasonTextColor } from '../../utils/seasonalColors';
import styles from './Login.module.scss';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const { seasonalTheme } = useSeasonalTheme();
  const seasonMode = seasonalTheme?.mode || 'none';
  const seasonStyle =
    seasonMode !== 'none'
      ? {
          '--season-bg': buildSeasonBackground(seasonalTheme),
          '--season-ink': getSeasonTextColor(seasonalTheme)
        }
      : undefined;
  const seasonBadgeIcon =
    seasonMode === 'navidad'
      ? '🎄'
      : seasonMode === 'ano_nuevo'
        ? '🥂'
        : seasonMode === 'personalizado'
          ? seasonalTheme.custom_emoji || '✨'
          : '';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccessMsg(null);

    try {
      if (isRegistering) {
        let telNorm = telefono.replace(/[^0-9]/g, '');
        if (telNorm.startsWith('0')) {
          telNorm = '58' + telNorm.substring(1);
        } else if (telNorm.length === 10 && telNorm.startsWith('4')) {
          telNorm = '58' + telNorm;
        }

        const { error: signUpError } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: {
            data: {
              nombre: nombre.trim(),
              telefono: telNorm
            }
          }
        });

        if (signUpError) throw signUpError;

        setSuccessMsg(
          'Solicitud enviada. Un administrador de Global\'s debe aprobar tu cuenta y asignar tu rol antes de poder ingresar.'
        );
        setNombre('');
        setTelefono('');
        setPassword('');
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password
        });
        if (signInError) throw signInError;
      }
    } catch (err) {
      setError(err.message || 'Ocurrió un error al autenticar.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.container}>
      <div
        className={`${styles.card} ${seasonMode !== 'none' ? styles.seasonActive : ''}`}
        style={seasonStyle}
      >
        <h2>{isRegistering ? 'Solicitar Acceso' : 'Iniciar Sesión'}</h2>
        <p className={styles.subtitle}>Gestor de Proyectos Global&apos;s</p>
        {seasonMode !== 'none' && seasonalTheme.message && (
          <p className={styles.seasonGreeting}>
            {seasonBadgeIcon && <span>{seasonBadgeIcon}</span>}
            <span>{seasonalTheme.message}</span>
          </p>
        )}

        <form onSubmit={handleSubmit} className={styles.form}>
          {isRegistering && (
            <>
              <div className={styles.inputGroup}>
                <label>Nombre y Apellido</label>
                <input
                  type="text"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  required
                  placeholder="Ej: Juan Pérez"
                />
              </div>
              <div className={styles.inputGroup}>
                <label>WhatsApp (solo números)</label>
                <input
                  type="tel"
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value.replace(/[^0-9]/g, ''))}
                  required
                  placeholder="Ej: 04141234567"
                />
              </div>
            </>
          )}

          <div className={styles.inputGroup}>
            <label>Correo Electrónico</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className={styles.inputGroup}>
            <label>Contraseña</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              required
            />
          </div>

          {error && <div className={styles.error}>{error}</div>}
          {successMsg && <div className={styles.success}>{successMsg}</div>}

          <button type="submit" disabled={loading} className={styles.btnSubmit}>
            {loading ? 'Cargando...' : isRegistering ? 'Enviar Solicitud' : 'Entrar'}
          </button>
        </form>

        <button
          className={styles.btnToggle}
          onClick={() => {
            setIsRegistering(!isRegistering);
            setError(null);
            setSuccessMsg(null);
          }}
          type="button"
        >
          {isRegistering ? '¿Ya tienes cuenta? Inicia sesión' : '¿Eres empleado nuevo? Solicita acceso'}
        </button>
      </div>
    </div>
  );
}
