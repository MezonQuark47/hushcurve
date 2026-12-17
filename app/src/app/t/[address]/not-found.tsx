import Link from "next/link";

export default function TokenNotFound() {
  return (
    <div className="empty">
      <h3>Token not found.</h3>
      <p>No such token on this launchpad.</p>
      <Link className="link" href="/">
        Back to tokens
      </Link>
    </div>
  );
}
