import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth/server";

// Accesos bloqueados: solo el administrador general (super_admin).
export default async function AccesosLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const { userId, role } = await getAuthContext();

    if (!userId) {
        redirect("/auth/login?acceso=bloqueado");
    }

    if (role !== "super_admin") {
        redirect("/dashboard");
    }

    return <>{children}</>;
}
