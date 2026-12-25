import { Resend } from "resend";

let cliente: Resend | null = null;

function obterCliente(): Resend {
  if (!cliente) {
    const chave = process.env.RESEND_API_KEY;
    if (!chave) throw new Error("RESEND_API_KEY em falta — ver .env.local.example");
    cliente = new Resend(chave);
  }
  return cliente;
}

/**
 * Remetente — precisa de um domínio verificado no Resend (dashboard deles).
 * Até isso estar feito, os emails falham a enviar; o resto do fluxo
 * (inscrição, confirmação, cancelamento) continua a funcionar na mesma,
 * só o envio real é que fica pendente dessa configuração.
 */
const DE = process.env.RESEND_FROM_EMAIL ?? "Foi Abaixo <alertas@foiabaixo.pt>";

export async function enviarEmail(params: { para: string; assunto: string; html: string }): Promise<void> {
  const resend = obterCliente();
  const { error } = await resend.emails.send({
    from: DE,
    to: params.para,
    subject: params.assunto,
    html: params.html,
  });
  if (error) throw new Error(`Resend: ${error.message}`);
}
