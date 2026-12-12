// Initials for an AI character, in one neutral style for everyone. Decorative: the person's
// name is always written next to it.
export default function Avatar({ initials }: { initials: string }) {
  return (
    <span className="avatar" aria-hidden="true">
      {initials}
    </span>
  )
}
