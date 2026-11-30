import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../supabase';
import { logAudit } from '../utils/audit';
import { requestFirebaseToken, setupOnMessageListener } from '../firebase';
import { ROLES } from '../config/roles';

const AuthContext = createContext(null);

function readCachedProfile(userId) {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(`globals_cached_profile_${userId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCachedProfile(profile) {
  if (!profile?.id) return;
  try {
    localStorage.setItem(`globals_cached_profile_${profile.id}`, JSON.stringify(profile));
  } catch {}
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [toastMessage, setToastMessage] = useState(null);
  const authInitRef = useRef(false);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const showToast = useCallback((title, body) => {
    setToastMessage({ title, body });
    setTimeout(() => setToastMessage(null), 5000);
  }, []);

  const fetchProfile = useCallback(async (userId) => {
    if (!userId) {
      setProfile(null);
      return null;
    }

    const cached = readCachedProfile(userId);
    if (typeof navigator !== 'undefined' && !navigator.onLine && cached) {
      setProfile(cached);
      return cached;
    }

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, email, nombre, telefono, rol, cargo, activo')
        .eq('id', userId)
        .single();

      if (error || !data) {
        if (cached) {
          setProfile(cached);
          return cached;
        }
        console.error('[AUTH] Error cargando perfil:', error?.message);
        setProfile(null);
        return null;
      }

      writeCachedProfile(data);
      setProfile(data);
      return data;
    } catch (err) {
      if (cached) {
        setProfile(cached);
        return cached;
      }
      console.error('[AUTH] Error de red cargando perfil:', err?.message);
      setProfile(null);
      return null;
    }
  }, []);

  const setupFirebasePush = useCallback(async (currentSession) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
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
        showToast(title, body);

        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.ready.then((reg) => {
              reg.showNotification(title, { body, icon: '/icon-192.png' });
            });
          } else {
            new Notification(title, { body, icon: '/icon-192.png' });
          }
        }
      });
    } catch (err) {
      console.warn('[FCM] No se pudo inicializar push:', err.message);
    }
  }, [showToast]);

  useEffect(() => {
    let isMounted = true;

    supabase.auth.getSession().then(async ({ data: { session: initialSession } }) => {
      if (!isMounted) return;
      setSession(initialSession);

      if (initialSession?.user) {
        const prof = await fetchProfile(initialSession.user.id);
        if (!authInitRef.current && prof?.activo && prof.rol !== ROLES.PENDIENTE) {
          authInitRef.current = true;
          if (navigator.onLine) {
            logAudit(initialSession, 'Inició sesión');
            setupFirebasePush(initialSession);
          }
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
          if (navigator.onLine) {
            logAudit(nextSession, 'Inició sesión');
            setupFirebasePush(nextSession);
          }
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

  useEffect(() => {
    if (isOnline && session?.user?.id) {
      fetchProfile(session.user.id);
    }
  }, [isOnline, session?.user?.id, fetchProfile]);

  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId || !isOnline) return;

    const channel = supabase
      .channel(`my_profile_${userId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${userId}` },
        (payload) => {
          if (payload.new) {
            writeCachedProfile(payload.new);
            setProfile(payload.new);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [session?.user?.id, isOnline]);

  const signOut = useCallback(async () => {
    if (session?.user?.id) {
      try { localStorage.removeItem(`globals_cached_profile_${session.user.id}`); } catch {}
    }
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    authInitRef.current = false;
  }, [session?.user?.id]);

  const isActive = Boolean(profile && profile.activo && profile.rol !== ROLES.PENDIENTE);

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        loading,
        isOnline,
        isActive,
        toastMessage,
        showToast,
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
