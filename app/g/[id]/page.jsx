import MultiLoader from "@/components/MultiLoader";

export default async function MultiGamePage({ params }) {
  const { id } = await params;
  return (
    <main className="App">
      <header className="App-header">
        <h1>Freebee</h1>
        <p>Spell as many words as you can — together</p>
      </header>
      <MultiLoader gameId={id} />
    </main>
  );
}
