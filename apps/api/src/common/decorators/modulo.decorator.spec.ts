import { Modulo } from './modulo.decorator';

describe('Modulo', () => {
  it('aceita o flag EPI isolado', () => {
    expect(() => Modulo('moduloAlmoxarifadoEpi')).not.toThrow();
  });
});
