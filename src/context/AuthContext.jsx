import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../supabase';
import { logAudit } from '../utils/audit';
import { requestFirebaseToken, setupOnMessageListener } from '../firebase';
import { ROLES } from '../config/roles';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toastMessage, setToastMessage] = useState(null);
  const authInitRef = useRef(false);

  const fetchProfile = useCallback(async (userId) => {
    if (!userId) {
      setProfile(null);
      return null;
    }
    const { data, error } = await supabase
      .from('profiles')
      .select('id, email, nombre, telefono, rol, cargo, activo')
      .eq('id', userId)
      .single();

    if (error) {
      console.error('[AUTH] Error cargando perfil:', error.message);
      setProfile(null);
      return null;
    }
    setProfile(data);
    return data;
  }, []);

  const setupFirebasePush = useCallback(async (currentSession) => {
    try {
      const token = await requestFirebaseToken();
      if (token && currentSession?.user?.id) {
        await supabase.from('fcm_tokens').upsert({
          token,
          user_id: currentSession.user.id
        });
      }
      setupOnMessageListener((payload) => {
        const title = payload.notification?.title || payload.data?.title || 'Notificación';
        const body = payload.notification?.body || payload.data?.body || 'Tienes un nuevo aviso';
        setToastMessage({ title, body });
        setTimeout(() => setToastMessage(null), 5000);

        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.ready.then((reg) => {
              reg.showNotification(title, { body, icon: '/favicon.svg' });
            });
          } else {
            new Notification(title, { body, icon: '/favicon.svg' });
          }
        }
      });
    } catch (err) {
      console.warn('[FCM] No se pudo inicializar push:', err.message);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    supabase.auth.getSession().then(async ({ data: { session: initialSession } }) => {
      if (!isMounted) return;
      setSession(initialSession);

      if (initialSession?.user) {
        const prof = await fetchProfile(initialSession.user.id);
        if (!authInitRef.current && prof?.activo && prof.rol !== ROLES.PENDIENTE) {
          authInitRef.current = true;
          logAudit(initialSession, 'Inició sesión');
          setupFirebasePush(initialSession);
        }
      }
      if (isMounted) setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, nextSession) => {
      if (!isMounted) return;
      setSession(nextSession);

      if (nextSession?.user) {
        const prof = await fetchProfile(nextSession.user.id);
        if (event === 'SIGNED_IN' && !authInitRef.current && prof?.activo && prof.rol !== ROLES.PENDIENTE) {
          authInitRef.current = true;
          logAudit(nextSession, 'Inició sesión');
          setupFirebasePush(nextSession);
        }
      } else {
        authInitRef.current = false;
        setProfile(null);
      }
      setLoading(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [fetchProfile, setupFirebasePush]);

  // Escuchar cambios en vivo del perfil (ej. cuando RRHH aprueba o cambia el rol)
  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) return;

    const channel = supabase
      .channel(`my_profile_${userId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${userId}` },
        (payload) => {
          if (payload.new) setProfile(payload.new);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [session?.user?.id]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    authInitRef.current = false;
  }, []);

  const isActive = Boolean(profile && profile.activo && profile.rol !== ROLES.PENDIENTE);

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        loading,
        isActive,
        toastMessage,
        refreshProfile: () => fetchProfile(session?.user?.id),
        signOut
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
