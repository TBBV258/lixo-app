// Recolixo — dados de demonstração (substituir por API/Supabase em produção)
const CONFIG = {
  appName: 'Recolixo',
  cidade: 'Maputo',
  prazoReagendarH: 48, // horas que a empresa tem para regularizar uma falha (igual a app_config.prazo_reagendar_h)
  autoConfirmaDias: 3, // dias até a recolha se confirmar sozinha (igual a app_config.auto_confirma_dias)
  comissao: 0.10, // comissão do Recolixo sobre cada pagamento
  moeda: 'MZN',
  smsObrigatorio: false, // passe a true quando o fornecedor de SMS estiver configurado no Supabase: remove o 'continuar sem código'
  providerId: 1   // empresa usada na vista "Empresa de Recolha" (demo)
};

// Coordenadas aproximadas dos centros das zonas (demo)
const ZONAS = [
  { id: 'polana',        nome: 'Polana Cimento', lat: -25.9600, lng: 32.5900 },
  { id: 'sommerschield', nome: 'Sommerschield',  lat: -25.9500, lng: 32.6000 },
  { id: 'baixa',         nome: 'Baixa',          lat: -25.9680, lng: 32.5730 },
  { id: 'costa-do-sol',  nome: 'Costa do Sol',   lat: -25.9190, lng: 32.6350 },
  { id: 'matola',        nome: 'Matola',         lat: -25.9620, lng: 32.4590 }
];

const DIAS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const EMPRESAS = [
  { id: 1, nome: 'EcoLixo Maputo',        zonas: ['polana', 'sommerschield', 'baixa'],                 dias: ['Seg', 'Qua', 'Sex'],               periodo: 'Manhã', preco: 850,  avaliacao: 4.8 },
  { id: 2, nome: 'LimpaFácil Moçambique', zonas: ['polana', 'sommerschield', 'baixa', 'costa-do-sol'], dias: ['Ter', 'Qui', 'Sáb'],               periodo: 'Tarde', preco: 1100, avaliacao: 4.6 },
  { id: 3, nome: 'VerdeMar Recolha',      zonas: ['polana', 'sommerschield', 'costa-do-sol', 'matola'], dias: ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'], periodo: 'Manhã', preco: 1450, avaliacao: 4.9 },
  { id: 4, nome: 'MatolaClean',           zonas: ['matola'],                                           dias: ['Ter', 'Sex'],                      periodo: 'Manhã', preco: 700,  avaliacao: 4.4 }
];

// Clientes (condomínios/empresas) já servidos pela empresa de demo (id 1)
const CLIENTES_DEMO = [
  { id: 'd1', nome: 'Condomínio Polana Plaza',   endereco: 'Av. Julius Nyerere',   zona: 'polana',        dias: ['Seg', 'Qua', 'Sex'], valor: 850, pago: true, lat: -25.9655, lng: 32.5935, lixo: true },
  { id: 'd2', nome: 'Residência Sommerschield',  endereco: 'Rua Kenneth Kaunda',   zona: 'sommerschield', dias: ['Seg', 'Qua', 'Sex'], valor: 850, pago: true, lat: -25.9488, lng: 32.6032, lixo: true },
  { id: 'd3', nome: 'Edifício Baixa Centro',     endereco: 'Av. 25 de Setembro',   zona: 'baixa',         dias: ['Seg', 'Qua', 'Sex'], valor: 850, pago: true, lat: -25.9702, lng: 32.5718, lixo: false },
  { id: 'd4', nome: 'Condomínio Mar Azul',       endereco: 'Av. Marginal',         zona: 'polana',        dias: ['Seg', 'Qua', 'Sex'], valor: 850, pago: false, lat: -25.9615, lng: 32.601, lixo: true },
  { id: 'd5', nome: 'Loja Central Comercial',    endereco: 'Rua da Sé',            zona: 'baixa',         dias: ['Seg', 'Qua', 'Sex'], valor: 850, pago: true, lat: -25.9668, lng: 32.5752, lixo: true },
  { id: 'd6', nome: 'Residencial Jardim',        endereco: 'Rua Pereira do Lago',  zona: 'sommerschield', dias: ['Seg', 'Qua', 'Sex'], valor: 850, pago: true, lat: -25.9535, lng: 32.5968, lixo: false }
];

const VEICULOS_DEMO = [
  { id: 'v1', placa: 'MPM-428-MC', tipo: 'Camião',  capacidade: '5 ton', status: 'ativo' },
  { id: 'v2', placa: 'MMP-117-MC', tipo: 'Carrinha', capacidade: '2 ton', status: 'manutenção' },
  { id: 'v3', placa: 'AFN-902-MP', tipo: 'Camião',  capacidade: '3 ton', status: 'ativo' }
];

const ROTAS_DEMO = [
  { id: 'r1', nome: 'Rota Polana & Sommerschield', zonas: ['polana', 'sommerschield'], dias: ['Seg', 'Qua', 'Sex'], hora: '07:30', placa: 'MPM-428-MC', ativa: true },
  { id: 'r2', nome: 'Rota Baixa Comercial',        zonas: ['baixa'],                   dias: ['Ter', 'Qui', 'Sáb'], hora: '09:00', placa: 'AFN-902-MP', ativa: true }
];
