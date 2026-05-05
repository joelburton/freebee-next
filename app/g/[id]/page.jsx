import MultiLoader from "@/components/MultiLoader";

export default async function MultiGamePage({ params }) {
  const { id } = await params;
  return (
    <main className="App">
      <MultiLoader gameId={id} />
    </main>
  );
}
