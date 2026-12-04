/* Previdog's do Tempo — alerta automático (roda no GitHub Actions a cada 10 min) */
process.env.TZ = 'America/Sao_Paulo';
const fs = require('fs');
const path = require('path');
const PD = require('../core.js');

const FORCAR = String(process.env.FORCAR || '').toLowerCase() === 'true';
const DIR = path.join(process.cwd(), '.previdogs'), FILE = path.join(DIR, 'enviados.json');
const NTFY = process.env.NTFY_SERVER || 'https://ntfy.sh';

async function main() {
  let cfg;
  fs.mkdirSync(DIR, { recursive: true });
  if (!process.env.PREVIDOGS_CONFIG) { console.log('Segredo PREVIDOGS_CONFIG ainda não configurado; nada a fazer.'); if (!fs.existsSync(FILE)) fs.writeFileSync(FILE, '{}'); return; }
  try { cfg = JSON.parse(process.env.PREVIDOGS_CONFIG); } catch (e) { throw new Error('Segredo PREVIDOGS_CONFIG inválido (não é JSON).'); }
  if (!cfg.ntfy) throw new Error('Configuração sem tópico do ntfy.');
  let sent = {}; try { sent = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) {}
  const now = new Date(), cache = {};
  for (const f of cfg.rotas || []) {
    if (!f.ativo && !FORCAR) continue;
    const dep = FORCAR ? PD.nextDep(f, now) : PD.favDepOn(f, now);
    if (!dep) continue;
    const key = f.id + '|' + PD.ymd(dep) + '|' + f.saida;
    const alertAt = new Date(+dep - (f.antec || 60) * 60e3);
    const due = FORCAR || (now >= alertAt && now < dep && !sent[key]);
    console.log(`Rota ${f.id} "${f.nome}": saída ${PD.ymd(dep)} ${PD.hm(dep)}, alerta ${PD.hm(alertAt)} → ${due ? 'ENVIAR' : sent[key] ? 'já enviado' : 'fora da janela'}`);
    if (!due) continue;
    let titulo, texto, prio = 3, tags = ['motorcycle'];
    try {
      const R = await PD.check(PD.favQuery(f, dep), { casa: cfg.casa, cache });
      const risks = R.legs.filter(l => l.res).map(l => l.res.risk);
      const maxR = risks.length ? Math.max(...risks) : null;
      const v = maxR == null ? 'Sem previsão' : PD.verdict({ risk: maxR })[0];
      titulo = `${f.nome} ${PD.hm(dep)}: ${v}${maxR == null ? '' : ' (' + Math.round(maxR * 100) + '%)'}`;
      texto = PD.summary(R.legs);
      if (maxR != null && maxR >= .6) { prio = 4; tags.push('cloud_with_rain'); }
      else if (maxR != null && maxR >= .15) tags.push('umbrella');
      else tags.push('sunny');
    } catch (e) {
      titulo = `${f.nome} ${PD.hm(dep)}: não consegui consultar`;
      texto = 'Erro: ' + e.message + ' Abra o app para tentar de novo.';
    }
    const r = await fetch(NTFY, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: cfg.ntfy, title: "Previdog's: " + titulo, message: texto, priority: prio, tags, click: (cfg.url || '') + '#rota-' + f.id, icon: (cfg.url || '') + 'icon-192.jpg' }) });
    if (!r.ok) throw new Error('ntfy respondeu ' + r.status);
    console.log('  enviado: ' + titulo);
    if (!FORCAR) sent[key] = now.toISOString();
  }
  const lim = Date.now() - 10 * 864e5;
  for (const k in sent) if (Date.parse(sent[k]) < lim) delete sent[k];
  fs.writeFileSync(FILE, JSON.stringify(sent));
}
main().catch(e => { console.error(e.message); try { fs.mkdirSync(DIR, { recursive: true }); if (!fs.existsSync(FILE)) fs.writeFileSync(FILE, '{}'); } catch (_) {} process.exit(1); });
