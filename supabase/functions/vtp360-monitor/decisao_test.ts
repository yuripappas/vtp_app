import { decidirAviso, textoDemora } from './decisao.ts';

const casos: [string, string, string, number, string | null][] = [
  ['retirada pronta, cliente não buscou', 'takeout', 'waiting_to_catch', -40, null],
  ['retirada pronta perto do prazo', 'takeout', 'ready', 0, null],
  ['retirada ainda em preparo no prazo', 'takeout', 'confirmed', 0, 'demora'],
  ['mesa pronta', 'onsite', 'ready', 0, null],
  ['entrega em preparo no prazo', 'delivery', 'confirmed', 0, 'demora'],
  ['entrega pronta sem sair', 'delivery', 'ready', 0, 'demora'],
  ['entrega com folga', 'delivery', 'confirmed', 10, null],
  ['entrega em rota 25 min além', 'delivery', 'released', -25, 'crise'],
  ['entrega em rota 10 min além', 'delivery', 'released', -10, null],
  ['entrega concluída', 'delivery', 'closed', -30, null],
  ['entrega cancelada', 'delivery', 'canceled', 0, null],
];
for (const [nome, order_type, status, min, esperado] of casos) {
  Deno.test(nome, () => {
    const r = decidirAviso({ order_type, status }, min);
    if (r !== esperado) throw new Error(`esperado ${esperado}, veio ${r}`);
  });
}
Deno.test('texto da retirada não fala em chegar', () => {
  const t = textoDemora({ order_type: 'takeout' }, ', Ana', '20:15');
  if (/chega/.test(t) || !/pronto para retirada por volta de 20:15/.test(t)) throw new Error(t);
});
