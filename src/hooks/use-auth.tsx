import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Session, User } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";
import { unsubscribeBackgroundPush } from "@/services/push.service";

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  loading: boolean;
}

const AuthContext = createContext<AuthContextValue>({
  session: null,
  user: null,
  loading: true,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();
  const currentUserId = useRef<string | null | undefined>(undefined);
  const previousSession = useRef<Session | null>(null);

  // Query keys in legacy domain hooks are not yet all user-scoped. Clear all
  // in-memory query/mutation cache whenever identity changes so another user
  // in the same browser can never momentarily see the previous account's data.
  const syncSession = useCallback((nextSession: Session | null) => {
    const nextUserId = nextSession?.user?.id ?? null;
    if (currentUserId.current !== nextUserId) {
      const previous = previousSession.current;
      if (previous && previous.user.id !== nextUserId) {
        // Supabase auth callbacks must not await auth methods. This cleanup
        // uses the previous bearer directly and never blocks the identity switch.
        void unsubscribeBackgroundPush(previous.access_token);
      }
      queryClient.clear();
      currentUserId.current = nextUserId;
    }
    previousSession.current = nextSession;
    setSession(nextSession);
  }, [queryClient]);

  useEffect(() => {
    let active = true;

    let subscription: { subscription: { unsubscribe: () => void } } | null = null;

    try {
      const auth = supabase.auth;
      const result = auth.onAuthStateChange((_event, nextSession) => {
        if (!active) return;
        syncSession(nextSession);
        setLoading(false);
      });
      subscription = result.data;

      void auth.getSession()
        .then(({ data }) => {
          if (!active) return;
          syncSession(data.session);
        })
        .catch((error) => {
          // Authentication must not be able to take down the public shell.
          // The auth screen will surface actionable errors when an operation
          // actually requires Supabase.
          console.error("[Supabase] Could not restore session", error);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } catch (error) {
      console.error("[Supabase] Could not initialize auth", error);
      if (active) setLoading(false);
    }

    return () => {
      active = false;
      subscription?.subscription.unsubscribe();
    };
  }, [syncSession]);

  const value = useMemo(
    () => ({ session, user: session?.user ?? null, loading }),
    [session, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}