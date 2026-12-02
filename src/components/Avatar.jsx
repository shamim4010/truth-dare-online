export default function Avatar({ user, size = 40 }) {
  const name = user?.username || "?";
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
        background: user?.avatarColor || "#8B5CF6",
        fontSize: size * 0.45,
      }}
      aria-label={name}
    >
      {initial}
    </div>
  );
}
