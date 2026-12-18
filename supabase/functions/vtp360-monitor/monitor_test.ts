import { prazoMs } from './decisao.ts';
import { rodarMonitor } from './monitor.ts';

const AGORA = Date.parse('2026-12-18T23:00:00Z');
const ha = (m: number) => new Date(AGORA - m * 60000).toISOString();
const ped = (o: Record<string, unknown>) => ({ display_id: 1, status: 'confirmed', order_type: 'delivery', customer_name: 'Ana Lima', cw_created_at: ha(50), estimated_time: 40, ...o });

// Banco de mentira: guarda o que foi escrito
// deno-lint-ignore no-explicit-any
function banco(pedidos: any[], conversas: any[] = []) {
  // deno-lint-ignore no-explicit-any
  const log: any[] = [], escritas: string[] = [];
  // deno-lint-ignore no-explicit-any
  const sb = { from(t: string): any {
    const eq: Record<string, unknown> = {};
    // deno-lint-ignore no-explicit-any
    const q: any = {
      select: () => q, in: () => q, gte: () => q, limit: () => q,
      eq: (c: string, v: unknown) => { eq[c] = v; return q; },
      maybeSingle: () => Promise.resolve({ data: conversas.find((c) => c.pedido_id === eq.pedido_id) ?? null }),
      update: () => { escritas.push(t); return q; }, insert: () => { escritas.push(t); return q; },
      // deno-lint-ignore no-explicit-any
      upsert: (l: any) => ({ select: () => {
        if (log.some((x) => x.pedido_id === l.pedido_id && x.acao === l.acao && x.modo === l.modo)) return Promise.resolve({ data: [] });
        log.push(l); return Promise.resolve({ data: [{ id: log.length }] });
      } }),
      // deno-lint-ignore no-explicit-any
      then: (ok: any) => ok({ data: t === 'cw_pedidos' ? pedidos : null, error: null }),
    };
    return q;
  } };
  return { sb, log, escritas };
}
const ok = (c: unknown, m: string) => { if (!c) throw new Error(m); };

Deno.test('modo teste: registra, não envia, não mexe na conversa e não repete', async () => {
  const conv = [{ id: 'c1', pedido_id: '1', bot_ativo: true, precisa_humano: false }];
  const b = banco([ped({ id: 1 }), ped({ id: 2, status: 'released', cw_created_at: ha(80) }), ped({ id: 3, order_type: 'takeout', status: 'waiting_to_catch' })], conv);
  const env: string[] = [];
  const f = (_: string, t: string) => { env.push(t); return Promise.resolve(); };
  await rodarMonitor(b.sb, {}, 'teste', f, AGORA);
  await rodarMonitor(b.sb, {}, 'teste', f, AGORA);
  ok(b.log.length === 2, `log ${b.log.length}`);
  ok(b.log[0].acao === 'demora' && b.log[0].bot_atende && b.log[1].acao === 'crise' && !b.log[1].tem_conversa, JSON.stringify(b.log));
  ok(!env.length && !b.escritas.length, 'modo teste escreveu fora do log');
});
Deno.test('modo enviar: só conversa com bot ativo, uma vez', async () => {
  const b = banco([ped({ id: 1 }), ped({ id: 2 }), ped({ id: 4 })], [
    { id: 'c1', pedido_id: '1', bot_ativo: true, precisa_humano: false }, { id: 'c2', pedido_id: '2', bot_ativo: false, precisa_humano: false }]);
  const env: string[] = [];
  const f = (c: string) => { env.push(c); return Promise.resolve(); };
  await rodarMonitor(b.sb, {}, 'enviar', f, AGORA);
  await rodarMonitor(b.sb, {}, 'enviar', f, AGORA);
  ok(env.join() === 'c1', env.join());
});
Deno.test('prazo: janela do canal, metas e agendado', () => {
  const min = (o: Record<string, unknown>) => (prazoMs(ped({ cw_created_at: ha(0), ...o }) as never, { metaPreparo: 15, metaEntrega: 40 }) - AGORA) / 60000;
  ok(min({}) === 50, 'janela'); ok(min({ estimated_time: null }) === 55, 'metas');
  ok(min({ estimated_time: null, order_type: 'takeout' }) === 15, 'retirada');
  ok(min({ order_timing: 'scheduled', schedule: { scheduled_date_time_start: new Date(AGORA + 36e5).toISOString() } }) === 70, 'agendado');
});
