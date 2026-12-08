import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireUser, getRequestMeta, STAFF_ROLES } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { temFotosReais } from "@/utils/fotos";

/**
 * Remove um complemento incluído por engano.
 * Só o admin ou quem o incluiu, e só enquanto não foi trabalhado em campo.
 */
export async function DELETE(
    req: NextRequest,
    { params }: { params: Promise<{ id: string; compId: string }> }
) {
    const { user, response } = await requireUser([...STAFF_ROLES, "PAINEL_PREFEITURA"]);
    if (response) return response;

    const { id, compId } = await params;

    try {
        const complemento = await prisma.complemento.findUnique({ where: { id: compId } });
        if (!complemento || complemento.inscimob !== id) {
            return NextResponse.json({ error: "Complemento não encontrado." }, { status: 404 });
        }

        if (user.role !== "ADMIN") {
            const incluiu = await prisma.auditLog.findFirst({
                where: { action: "CREATE_COMPLEMENTO", resource: "complemento", resourceId: compId, userId: user.id },
                select: { id: true }
            });
            if (!incluiu) {
                return NextResponse.json({ error: "Você só pode remover complementos que você incluiu." }, { status: 403 });
            }
        }

        if (complemento.status !== "NAO_INICIADO" || complemento.liberadoInstalacao || temFotosReais(complemento.fotos)) {
            return NextResponse.json({ error: "Só é possível remover complementos ainda não iniciados, não liberados e sem foto." }, { status: 400 });
        }

        await prisma.complemento.delete({ where: { id: compId } });

        await createAuditLog({
            userId: user.id,
            userEmail: user.email || "desconhecido",
            action: "DELETE_COMPLEMENTO",
            resource: "complemento",
            resourceId: compId,
            details: { inscimob: id, before: complemento },
            ...getRequestMeta(req)
        });

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error("Erro ao remover complemento:", error);
        return NextResponse.json({ error: "Erro ao remover complemento." }, { status: 500 });
    }
}
