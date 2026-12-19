import BackupSection from "../../src/components/BackupSection";

export default function BackupPage() {
  return (
    <main>
      <header className="top">
        <h1>Backup</h1>
        <p>Exportação e restauração dos dados compartilhados · backup compartilhado somente para administrador</p>
      </header>
      <BackupSection />
    </main>
  );
}
