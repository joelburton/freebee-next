import "./globals.css";

export const metadata = {
  title: "Freebee",
  description: "A spelling bee clone",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
