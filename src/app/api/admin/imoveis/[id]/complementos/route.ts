import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireUser, getRequestMeta, STAFF_ROLES } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";

/**
 * Inclui um complemento (unidade) num imóvel já cadastrado.
 * Liberado para quem cadastra imóvel, inclusive o Painel Prefeitura.
 */
export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { user, response } = await requireUser([...STAFF_ROLES, "PAINEL_PREFEITURA"]);
    if (response) return response;

    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const numeroPredial = String(body.numeroPredial ?? "").trim();

    if (!numeroPredial) {
        return NextResponse.json({ error: "Informe o número do complemento (ex.: CS1, AP 101)." }, { status: 400 });
    }
    if (numeroPredial.length > 30) {
        return NextResponse.json({ error: "O número do complemento deve ter no máximo 30 caracteres." }, { status: 400 });
    }

    try {
        const imovel = await prisma.imovel.findUnique({
            where: { inscimob: id },
            select: { inscimob: true, numeroAInstalar: true, complementos: { select: { unidade: true, numeroPredial: true } } }
        });
        if (!imovel) {
            return NextResponse.json({ error: "Imóvel não encontrado." }, { status: 404 });
        }

        const normalizar = (s: string) => s.replace(/\s+/g, " ").trim().toUpperCase();
        if (imovel.complementos.some(c => normalizar(c.numeroPredial) === normalizar(numeroPredial))) {
            return NextResponse.json({ error: `O complemento ${numeroPredial} já existe neste imóvel.` }, { status: 400 });
        }

        // A planilha usa um código próprio em "unidade"; no cadastro manual usamos o próprio número,
        // com sufixo se por acaso já houver uma unidade com esse código
        const unidades = new Set(imovel.complementos.map(c => c.unidade));
        let unidade = numeroPredial;
        for (let n = 2; unidades.has(unidade); n++) unidade = `${numeroPredial}-${n}`;

        const complemento = await prisma.complemento.create({
            data: {
                inscimob: id,
                unidade,
                numeroPredial,
                status: "NAO_INICIADO",
                liberadoInstalacao: false
            }
        });

        await createAuditLog({
            userId: user.id,
            userEmail: user.email || "desconhecido",
            action: "CREATE_COMPLEMENTO",
            resource: "complemento",
            resourceId: complemento.id,
            details: { inscimob: id, numeroImovel: imovel.numeroAInstalar, after: complemento },
            ...getRequestMeta(req)
        });

        return NextResponse.json({ success: true, complemento });
    } catch (error) {
        console.error("Erro ao incluir complemento:", error);
        return NextResponse.json({ error: "Erro ao incluir complemento." }, { status: 500 });
    }
}
