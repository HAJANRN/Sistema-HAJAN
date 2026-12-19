const login = async (page, usuario, senha) => {
  await page.fill('input[name=username]', usuario);
  await page.fill('input[name=password]', senha);
};
const menu = (manual, equipe) => ({
  nome: `entrar-menu-${manual}`,
  equipe,
  preparar: (page) => page.setViewportSize({ width: 1366, height: 820 }),
  pronto: '#menu-lateral',
  marcar: ['#menu-lateral [aria-label="Recolher menu"]', '.sidebar-foot button:has-text("Trocar senha")', '.sidebar-foot button:has-text("Sair dos outros")', '.sidebar-foot button >> nth=-1'],
  recorte: '#menu-lateral',
});

export default [
  {
    nome: 'entrar-login',
    pronto: '.login-card',
    preparar: (page) => login(page, 'seu.usuario', 'sua-senha'),
    marcar: ['input[name=username]', 'input[name=password]', '.login-submit'],
    recorte: '.login-card',
  },
  {
    nome: 'entrar-troca',
    preparar: async (page, demo) => {
      await login(page, 'nina.nova', demo.contas.logistica.senha);
      await page.click('.login-submit');
    },
    pronto: '.trocar-senha',
    marcar: ['.trocar-senha input >> nth=0', '.trocar-senha input >> nth=1', '.trocar-senha input >> nth=2', '.trocar-senha button:has-text("Salvar")'],
    recorte: '.trocar-senha',
  },
  menu('logistica', 'logistica'),
  menu('adm', 'administracao'),
  {
    nome: 'entrar-avisos',
    equipe: 'logistica',
    preparar: (page) => page.click('.notif-sino'),
    pronto: '.notif-lista li',
    marcar: ['.notif-sino', '.notif-fora'],
  },
];
