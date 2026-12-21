"use client";

import { createContext, useContext, useState, useEffect } from "react";
import type { UserRole } from "@/types";
import { createClient } from "@/lib/supabase/client";
import type { Permiso } from "@/lib/permisos";

interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  fotoPerfil?: string;
  activo?: boolean;
  distribuidorId?: string; // FASE 21
  permisos?: Permiso[]; // permisos efectivos (rol + ajustes del empleado)
}

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchUser() {
      try {
        const response = await fetch("/api/auth/me");
        const data = await response.json();
        if (data.success && data.user) {
          setUser(data.user);
        } else if (data.bloqueado) {
          // Cuenta deshabilitada: cerrar la sesión y mandar al login con aviso.
          await createClient().auth.signOut();
          window.location.href = "/auth/login?acceso=bloqueado";
          return;
        }
      } catch {
        // Sin usuario autenticado
      } finally {
        setLoading(false);
      }
    }
    fetchUser();
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

/**
 * ¿El usuario actual tiene este permiso? (solo para mostrar u ocultar en pantalla;
 * la seguridad real está en el servidor). super_admin siempre sí.
 * Mientras carga devuelve false.
 */
export function usePermiso(permiso: Permiso): boolean {
  const { user } = useContext(AuthContext);
  if (!user) return false;
  if (user.role === "super_admin") return true;
  return user.permisos?.includes(permiso) ?? false;
}
