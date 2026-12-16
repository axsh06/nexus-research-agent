import "./style.css";
export const metadata = {
  title: "Nexus · Research workspace",
  description: "Explore a topic with cited sources",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
