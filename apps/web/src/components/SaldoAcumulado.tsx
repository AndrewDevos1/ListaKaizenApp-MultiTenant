import type { AcumuladoPonto } from '@/lib/espelho-rh';
import { dataBR } from '@/lib/formatar';
import styles from './SaldoAcumulado.module.css';

function horas(valor: number) {
  const minutos = Math.abs(valor);
  const sinal = valor > 0 ? '+' : valor < 0 ? '-' : '';
  return sinal + String(Math.floor(minutos / 60)).padStart(2, '0') + ':' + String(minutos % 60).padStart(2, '0');
}

type Props = { dados?: AcumuladoPonto | null; gestor?: boolean };

export default function SaldoAcumulado({ dados, gestor = false }: Props) {
  // O campo pode estar ausente durante a atualização dos serviços.
  if (dados === undefined) return null;
  if (!dados?.fim) {
    return (
      <section aria-label="Saldo acumulado" className={styles.painel}>
        <strong>Saldo acumulado</strong>
        <div className={styles.nota}>
          {dados ? 'O vínculo começa em ' + dataBR(dados.inicio) + '. Ainda não há saldo para este período.'
            : gestor ? 'Informe a data de admissão acima para calcular o saldo.'
            : 'Peça ao gestor que informe sua data de admissão para calcular o saldo.'}
        </div>
      </section>
    );
  }

  const saldo = dados.saldoMinutos;
  const parcial = dados.diasPendentes > 0 || dados.diasSemReferencia > 0;
  return (
    <section aria-label="Saldo acumulado" className={styles.painel}>
      <div className={styles.linha}>
        <div>
          <strong>Saldo acumulado{parcial && ' parcial'}</strong>
          {saldo === null ? <div>Ainda sem dias apurados</div> : (
            <div className={styles.resultado} data-sinal={Math.sign(saldo)}>
              <strong>{horas(saldo)}</strong>
              <span>{saldo > 0 ? 'a favor' : saldo < 0 ? 'a compensar' : 'em dia'}</span>
            </div>
          )}
          <div className={styles.nota}>{dataBR(dados.inicio)} a {dataBR(dados.fim)}</div>
        </div>
        {saldo !== null && (
          <dl className={styles.parcelas}>
            <div><dt>Horas a mais</dt><dd>{horas(dados.minutosPositivos)}</dd></div>
            <div><dt>Horas a menos</dt><dd>{horas(dados.minutosNegativos)}</dd></div>
            <div><dt>Ajustes</dt><dd>{horas(dados.minutosAjustes)}</dd></div>
          </dl>
        )}
      </div>
      {parcial && (
        <div className={styles.aviso}>
          {dados.diasPendentes > 0 && <div>
            {dados.diasPendentes === 1
              ? 'Batidas incompletas em ' + dataBR(dados.primeiraPendencia) + '.'
              : dados.diasPendentes + ' dias com batidas incompletas, a partir de ' + dataBR(dados.primeiraPendencia) + '.'}
          </div>}
          {dados.diasSemReferencia > 0 && <div>
            {dados.diasSemReferencia === 1
              ? 'Sem jornada de referência em ' + dataBR(dados.primeiroSemReferencia) + '.'
              : dados.diasSemReferencia + ' dias sem jornada de referência, a partir de ' + dataBR(dados.primeiroSemReferencia) + '.'}
          </div>}
          Essas datas e seus ajustes ficam fora do cálculo até a conferência.
        </div>
      )}
      <p className={styles.nota}>
        O saldo soma os dias apurados desde a admissão, inclusive os da semana em andamento. Os ajustes já estão incluídos.
      </p>
    </section>
  );
}
