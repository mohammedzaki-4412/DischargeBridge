import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { fetchCurrentUser, switchDemoRole as apiSwitchDemoRole } from '../services/api.js';
import { isSupabaseConfigured, supabase } from '../services/supabase.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [profile, setProfile] = useState({
    role: 'patient',
    patientId: null,
    demoRoleSwitchEnabled: false,
  });

  const refreshProfile = useCallback(async (activeSession) => {
    const targetSession = activeSession ?? session;
    if (!targetSession?.access_token) {
      setProfile({ role: 'patient', patientId: null, demoRoleSwitchEnabled: false });
      return;
    }
    try {
      const data = await fetchCurrentUser();
      setProfile({
        role: data?.user?.role || 'patient',
        patientId: data?.user?.patientId || null,
        demoRoleSwitchEnabled: Boolean(data?.demoRoleSwitchEnabled),
      });
    } catch {
      // Keep default patient role if API is temporarily unreachable
    }
  }, [session]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return undefined;
    }

    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (mounted) {
        const nextSession = data?.session ?? null;
        setSession(nextSession);
        setLoading(false);
        if (nextSession) {
          refreshProfile(nextSession);
        }
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (mounted) {
        setSession(nextSession ?? null);
        setLoading(false);
        if (nextSession) {
          refreshProfile(nextSession);
        } else {
          setProfile({ role: 'patient', patientId: null, demoRoleSwitchEnabled: false });
        }
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  async function signIn({ email, password }) {
    if (!supabase) {
      throw new Error(
        'Supabase client is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to client/.env.'
      );
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    if (data?.session) {
      await refreshProfile(data.session);
    }
    return data;
  }

  async function signUp({ email, password, displayName }) {
    if (!supabase) {
      throw new Error(
        'Supabase client is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to client/.env.'
      );
    }
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          display_name: displayName?.trim() || email.split('@')[0],
        },
      },
    });
    if (error) throw error;
    if (data?.session) {
      await refreshProfile(data.session);
    }
    return data;
  }

  async function signOut() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    setProfile({ role: 'patient', patientId: null, demoRoleSwitchEnabled: false });
  }

  async function switchDemoRole(nextRole) {
    const data = await apiSwitchDemoRole(nextRole);
    setProfile((prev) => ({
      ...prev,
      role: data?.user?.role || nextRole,
    }));
    return data;
  }

  const value = {
    isConfigured: isSupabaseConfigured,
    session,
    user: session?.user ?? null,
    role: profile.role,
    patientId: profile.patientId,
    demoRoleSwitchEnabled: profile.demoRoleSwitchEnabled,
    loading,
    signIn,
    signUp,
    signOut,
    refreshProfile,
    switchDemoRole,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
