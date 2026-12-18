// Regra do monitor: quando avisar o cliente. Separada do index para ser testável.
//
// Retirada (e mesa): o compromisso da loja termina quando o pedido fica pronto.
// Depois disso não existe atraso nem motoboy — quem demora a buscar é o cliente.

export type Aviso = 'crise' | 'demora' | null;
type Pedido = { status?: string; order_type?: string };
type PedidoPrazo = Pedido & {
  cw_created_at: string; estimated_time?: number | null; order_timing?: string | null;
  schedule?: { scheduled_date_time_start?: string } | null;
};
export type Metas = { metaPreparo?: number; metaEntrega?: number };

// Mesmo prazo do KDS: o canal promete uma janela de 10 min e o atraso é passar do fim dela.
export const JANELA_MIN = 10;
export function prazoMs(p: PedidoPrazo, metas: Metas = {}): number {
  const ag = p.order_timing === 'scheduled' && p.schedule?.scheduled_date_time_start;
  if (ag) return new Date(ag).getTime() + JANELA_MIN * 60000;
  const min = p.estimated_time
    ? p.estimated_time + JANELA_MIN
    : (metas.metaPreparo ?? 20) + (ehEntrega(p) ? metas.metaEntrega ?? 40 : 0);
  return new Date(p.cw_created_at).getTime() + min * 60000;
}

const EM_PREPARO = ['confirmed', 'scheduled_confirmed', 'waiting_waiter_confirmation'];

export function ehEntrega(p: Pedido): boolean {
  return p.order_type === 'delivery';
}

export function decidirAviso(p: Pedido, minutosFaltando: number): Aviso {
  const status = p.status ?? '';
  const entrega = ehEntrega(p);
  // Motoboy sumido: saiu para entrega e passou 20 min do prazo
  if (entrega && status === 'released' && minutosFaltando < -20) return 'crise';
  // Falta 1 minuto para o prazo e ainda não saiu (entrega) ou não ficou pronto (retirada)
  const pendente = EM_PREPARO.includes(status) || (entrega && status === 'ready');
  if (pendente && minutosFaltando <= 1 && minutosFaltando > -5) return 'demora';
  return null;
}

export function textoDemora(p: Pedido, saudacao: string, horario: string): string {
  const quando = ehEntrega(p) ? `Seu pedido chega por volta de ${horario}.` : `Seu pedido fica pronto para retirada por volta de ${horario}.`;
  return `Oi${saudacao}, pedimos desculpas! Tivemos uma demanda maior aqui hoje. ${quando} Obrigado pela paciência!`;
}

export function textoCrise(saudacao: string): string {
  return `Oi${saudacao}, pedimos desculpas pela espera! Estou acionando nossa equipe agora para verificar o que aconteceu com seu pedido. Um momento!`;
}
