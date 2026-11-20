import { catalogoHabilitado } from './catalogoHabilitado';

const sa = { role: 'SUPER_ADMIN' };
const adm = (v?: boolean) => ({ role: 'ADMIN', modulos: { moduloCatalogoFornecedor: v } });

describe('catalogoHabilitado', () => {
  it('SUPER_ADMIN usa a flag do tenant selecionado', () => {
    expect(catalogoHabilitado(sa, { moduloCatalogoFornecedor: true })).toBe(true);
    expect(catalogoHabilitado(sa, { moduloCatalogoFornecedor: false })).toBe(false);
  });
  it('SUPER_ADMIN com flag indeterminada falha seguro', () => {
    expect(catalogoHabilitado(sa, null)).toBe(false);
    expect(catalogoHabilitado(sa, {})).toBe(false);
  });
  it('admin comum usa user.modulos e ignora flags do tenant', () => {
    expect(catalogoHabilitado(adm(true), null)).toBe(true);
    expect(catalogoHabilitado(adm(false), { moduloCatalogoFornecedor: true })).toBe(false);
    expect(catalogoHabilitado(adm(), null)).toBe(false);
  });
  it('sem usuário => false', () => expect(catalogoHabilitado(null, null)).toBe(false));
});
