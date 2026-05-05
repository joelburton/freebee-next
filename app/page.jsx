import GameLoader from "@/components/GameLoader";

export default function Page() {
  return (
    <main className="App">
      <header className="App-header">
        <h1>Freebee</h1>
        <p>Spell as many words as you can</p>
      </header>
      <GameLoader />
    </main>
  );
}
