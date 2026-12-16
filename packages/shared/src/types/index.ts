import { UserRole } from '../enums';

export interface AuthUser {
  id: number;
  nome: string;
  email: string;
  role: UserRole;
  restauranteId: number | null;
  restaurante?: Pick<Restaurante, 'id' | 'nome'> | null;
  avatarUrl?: string | null;
  impersonating?: boolean;
  impersonationSessionId?: number;
  modulos?: RestauranteModulos | null;
}

export interface RestauranteModulos {
  moduloPonto: boolean;
  moduloFuncionarios: boolean;
  moduloCatalogoFornecedor: boolean;
  moduloAlmoxarifadoEpi: boolean;
}

export interface Sessao {
  aviso: { tipo: 'anterior' | 'novo'; ate: number } | null;
  id: string;
  minutos: number;
  pessoal: number | null;
  restaurante: number | null;
  global: number;
  origem: 'dispositivo' | 'restaurante' | 'global';
  ultimaAtividade: number;
  servidor: number;
}

export interface LoginResponse {
  sessao?: Sessao;
  accessToken: string;
  user: AuthUser;
}

export interface Restaurante {
  id: number;
  nome: string;
  cnpj: string | null;
  ativo: boolean;
}

export interface Item {
  id: number;
  nome: string;
  unidadeMedida: string;
  ativo: boolean;
  restauranteId: number;
}

export interface Area {
  id: number;
  nome: string;
  restauranteId: number;
}

export interface Lista {
  id: number;
  nome: string;
  restauranteId: number;
  deletado: boolean;
}

export interface ListaItemRef {
  id: number;
  listaId: number;
  itemId: number;
  quantidadeMinima: number;
  quantidadeAtual: number;
  item?: Item;
}
