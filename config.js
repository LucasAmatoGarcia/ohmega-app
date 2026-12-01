// Configuração do app da OHMEGA UFMT.
// 1) Cole a Project URL e a chave publishable (ou "anon") do seu projeto Supabase.
//    Com os dois vazios, o app abre em MODO DEMONSTRAÇÃO (dados fictícios, nada é salvo).
// 2) Identidade visual (da Apresentação Institucional): verde OHMEGA #59BE48, símbolo Ω e marca "OHMEGA".
//    Os tons claros/escuros e a cor do texto sobre o verde são calculados sozinhos a partir do ACENTO.
window.OMEGA_CONFIG = {
  SUPABASE_URL: 'https://pccxzwnasbvkealjmqmi.supabase.co',
  SUPABASE_KEY: 'sb_publishable_CSsftmbxTAdwMo9C1gmusQ_hI4HISaf',

  NOME: 'OHMEGA UFMT',
  CURTO: 'OHMEGA',
  ACENTO: '#59BE48',
  LOGO: 'icons/simbolo.png',   // símbolo Ω (cabeçalho e tela de entrada)
  MARCA: 'icons/marca.png',    // logotipo "OHMEGA" (tela de entrada); deixe '' para mostrar o NOME em texto
  AREAS: ['Elétrica', 'Mecânica', 'Gestão', 'Marketing', 'Outra'],
  // "Esqueci minha senha" por e-mail só funciona com um SMTP próprio configurado no Supabase.
  // Com false, o app orienta a pedir a um admin (Equipe › nome › Redefinir senha).
  RESET_POR_EMAIL: false,
};
