export function criarConsultaAtual() {
  let atual = 0;
  return { iniciar: () => ++atual, atual: (consulta: number) => consulta === atual };
}
