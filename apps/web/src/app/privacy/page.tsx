import Link from 'next/link';

export default function PrivacyPage() {
  return <main className="container py-5" style={{ maxWidth: 720 }}><h1>Política de privacidade</h1><p role="status">Texto jurídico ainda não aprovado. Cadastro indisponível até a publicação da versão final.</p><Link href="/register">Voltar ao cadastro</Link></main>;
}
