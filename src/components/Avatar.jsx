const PALETTE = ["#E8401F", "#2C9ED8", "#D98B0B", "#7A4FD0", "#1E9E6A", "#C23B7E", "#4A6CF0", "#B8651B"];
function colorFor(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

/** The name other players should see: the custom display name when one is
 * set, otherwise the login username. */
export function displayNameOf(user) {
  const dn = (user?.displayName || "").trim();
  return dn || user?.username || "?";
}

export default function Avatar({ user, size = 40 }) {
  const name = displayNameOf(user);
  const initial = name.slice(0, 1).toUpperCase();
  if (user?.avatarUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={user.avatarUrl}
        alt={name}
        className="rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className="flex items-center justify-center rounded-full font-bold text-white shrink-0"
      style={{
        width: size,
        height: size,
        background: user?.avatarColor || colorFor(user?.username || name),
        fontSize: size * 0.45,
      }}
      aria-label={name}
    >
      {initial}
    </div>
  );
}
