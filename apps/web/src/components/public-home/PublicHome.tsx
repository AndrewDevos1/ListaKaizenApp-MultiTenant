import Link from 'next/link';
import {
  FiArrowDown,
  FiArrowRight,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiClipboard,
  FiHome,
  FiList,
  FiPackage,
  FiSettings,
  FiUsers,
} from 'react-icons/fi';
import styles from './PublicHome.module.css';

const features = [
  {
    icon: FiList,
    title: 'Listas e compras',
    text: 'Reúna os itens, acompanhe o que precisa de reposição e organize as compras com sua equipe.',
    detail: 'Do que falta ao que precisa chegar.',
  },
  {
    icon: FiPackage,
    title: 'Solicitações acompanhadas',
    text: 'Revise as solicitações de compra e registre o recebimento dos itens em um só lugar.',
    detail: 'Cada etapa com mais clareza.',
  },
  {
    icon: FiClipboard,
    title: 'Rotinas com responsáveis',
    text: 'Organize os procedimentos do restaurante, distribua responsabilidades e acompanhe as execuções.',
    detail: 'Da abertura ao fechamento.',
  },
];

const steps = [
  { title: 'Crie seu restaurante', text: 'Cadastre seus dados e o nome do restaurante para começar.' },
  { title: 'Confirme seu e-mail', text: 'Abra a mensagem recebida e confirme sua conta pelo botão.' },
  { title: 'Organize a operação', text: 'Entre no seu painel e comece pelas listas e rotinas da equipe.' },
];

function ProductPreview() {
  return (
    <figure className={styles.preview} aria-label="Demonstração ilustrativa de listas e rotinas, com dados fictícios">
      <div className={styles.previewStage}>
        <div className={styles.productWindow}>
          <div className={styles.productSidebar} aria-hidden="true">
            <div className={styles.productBrand}>Gestão<br />Kaizen<span /></div>
            <div className={styles.previewNavActive}><FiHome /> Início</div>
            <div className={styles.previewNavItem}><FiList /> Listas</div>
            <div className={styles.previewNavItem}><FiCalendar /> Rotinas</div>
            <div className={styles.previewNavItem}><FiUsers /> Equipe</div>
            <div className={styles.previewNavSettings}><FiSettings /> Configurações</div>
          </div>
          <div className={styles.productContent}>
            <div className={styles.productTopbar}>
              <span className={styles.productEyebrow}>SEU ESPAÇO DE GESTÃO</span>
              <span className={styles.demoBadge}>Demonstração</span>
            </div>
            <div className={styles.restaurantName}>Restaurante exemplo</div>
            <div className={styles.listHeading}>
              <span className={styles.listIcon}><FiList aria-hidden="true" /></span>
              <div><strong>Lista de reposição</strong><span>Cozinha · organização do dia</span></div>
            </div>
            <div className={styles.demoList}>
              <div className={styles.demoRow}>
                <span className={styles.checkedBox} aria-hidden="true"><FiCheck /></span>
                <div><strong>Arroz</strong><span>Pacote 5 kg</span></div>
                <span className={styles.statusReady}>Em dia</span>
              </div>
              <div className={styles.demoRow}>
                <span className={styles.emptyBox} aria-hidden="true" />
                <div><strong>Azeite</strong><span>Garrafa 500 ml</span></div>
                <span className={styles.statusPending}>Repor</span>
              </div>
              <div className={styles.demoRow}>
                <span className={styles.checkedBox} aria-hidden="true"><FiCheck /></span>
                <div><strong>Hortaliças</strong><span>Maço</span></div>
                <span className={styles.statusReady}>Em dia</span>
              </div>
            </div>
            <div className={styles.previewHint}><FiUsers aria-hidden="true" /> Sua equipe, na mesma página.</div>
          </div>
        </div>
        <div className={styles.routineCard}>
          <div className={styles.routineHeading}><span><FiClipboard aria-hidden="true" /></span><strong>Rotina de abertura</strong></div>
          <div className={styles.routineRow}><span className={styles.checkedBox} aria-hidden="true"><FiCheck /></span>Conferir insumos</div>
          <div className={styles.routineRow}><span className={styles.emptyBox} aria-hidden="true" />Preparar a equipe</div>
          <div className={styles.routineRow}><span className={styles.emptyBox} aria-hidden="true" />Revisar as listas</div>
        </div>
      </div>
      <figcaption>Prévia ilustrativa · dados de demonstração</figcaption>
    </figure>
  );
}

export default function PublicHome() {
  return (
    <div className={styles.home}>
      <a className={styles.skipLink} href="#conteudo">Pular para o conteúdo</a>
      <header className={styles.header}>
        <div className={`${styles.frame} ${styles.headerInner}`}>
          <Link className={styles.brand} href="/" aria-label="Gestão Kaizen — início"><img src="/brand/k-azul.svg" alt="" width="32" height="29" style={{ verticalAlign: 'middle', marginRight: 6 }} />Gestão Kaizen<span className={styles.brandDot}>.</span></Link>
          <nav className={styles.nav} aria-label="Navegação principal">
            <a href="#recursos">Recursos</a>
            <a href="#como-funciona">Como funciona</a>
          </nav>
          <div className={styles.headerActions}>
            <Link className={styles.loginLink} href="/login">Entrar</Link>
            <Link className={`${styles.primaryAction} ${styles.headerSignup}`} href="/register">Criar conta <FiArrowRight aria-hidden="true" /></Link>
          </div>
        </div>
      </header>

      <main id="conteudo" tabIndex={-1}>
        <section className={`${styles.frame} ${styles.hero}`} aria-labelledby="home-title">
          <div className={styles.heroCopy}>
            <span className={styles.betaBadge}><span aria-hidden="true" /> Beta gratuito</span>
            <h1 id="home-title">Mais organização.{' '}<span>Mais tempo para</span>{' '}seu restaurante.</h1>
            <p className={styles.heroDescription}>Listas, rotinas e equipe em um só lugar. Organize o dia a dia e acompanhe o que precisa acontecer.</p>
            <div className={styles.heroActions}>
              <Link className={styles.primaryAction} href="/register">Criar meu restaurante <FiArrowRight aria-hidden="true" /></Link>
              <Link className={styles.secondaryAction} href="/login">Entrar</Link>
            </div>
            <p className={styles.betaNote}>Uso gratuito durante o beta.</p>
            <a className={styles.discoverLink} href="#recursos">Conheça o Gestão Kaizen <FiArrowDown aria-hidden="true" /></a>
          </div>
          <ProductPreview />
        </section>

        <section id="recursos" className={`${styles.frame} ${styles.featuresSection}`} aria-labelledby="features-title">
          <div className={styles.sectionHeading}>
            <span className={styles.eyebrow}>Feito para o dia a dia</span>
            <h2 id="features-title">Cada parte da operação.<br /><span>Mais fácil de acompanhar.</span></h2>
            <p>O que sua equipe precisa fazer, reunido em um lugar para você organizar.</p>
          </div>
          <div className={styles.featureGrid}>
            {features.map(({ icon: Icon, title, text, detail }) => (
              <article className={styles.featureCard} key={title}>
                <span className={styles.featureIcon}><Icon aria-hidden="true" /></span>
                <h3>{title}</h3>
                <p>{text}</p>
                <span className={styles.featureDetail}><FiCheckCircle aria-hidden="true" />{detail}</span>
              </article>
            ))}
          </div>
        </section>

        <section id="como-funciona" className={styles.stepsSection} aria-labelledby="steps-title">
          <div className={styles.frame}>
            <div className={styles.stepsIntro}>
              <div><span className={styles.eyebrow}>Comece pelo simples</span><h2 id="steps-title">Seu próximo passo<br />é organizar o primeiro.</h2></div>
              <p>Crie o espaço do seu restaurante e vá organizando a operação no ritmo da sua equipe.</p>
            </div>
            <ol className={styles.stepGrid}>
              {steps.map(({ title, text }, index) => (
                <li className={styles.step} key={title}>
                  <span className={styles.stepNumber} aria-hidden="true">0{index + 1}</span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className={`${styles.frame} ${styles.closingSection}`} aria-labelledby="closing-title">
          <div><span className={styles.eyebrow}>Gestão Kaizen</span><h2 id="closing-title">Vamos organizar<br />seu restaurante?</h2><p>Comece com uma lista. Evolua com a sua equipe.</p></div>
          <div className={styles.closingActions}>
            <Link className={styles.primaryAction} href="/register">Criar meu restaurante <FiArrowRight aria-hidden="true" /></Link>
            <span>Uso gratuito durante o beta.</span>
            <Link className={styles.existingAccount} href="/login">Já tenho conta. Entrar <FiArrowRight aria-hidden="true" /></Link>
          </div>
        </section>
      </main>

      <footer className={`${styles.frame} ${styles.footer}`}>
        <div><Link className={styles.footerBrand} href="/"><img src="/brand/k-azul.svg" alt="" width="24" height="22" style={{ verticalAlign: 'middle', marginRight: 6 }} />Gestão Kaizen<span className={styles.brandDot}>.</span></Link><p>Organização para o dia a dia do restaurante.</p></div>
        <nav aria-label="Links do rodapé"><a href="#recursos">Recursos</a><Link href="/login">Entrar</Link><Link href="/register">Criar conta</Link></nav>
      </footer>
    </div>
  );
}
