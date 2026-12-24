/**
 * A key as it is typed: letters in lowercase, since App.tsx binds the lowercase `event.key` and an uppercase letter,
 * which needs Shift, does nothing. In a button on the accent gradient it takes the white of its text and has no fill,
 * since a light one would cost the letter its contrast.
 */
export default function Kbd({ children }: { children: string }) {
  return (
    <kbd className="inline-block min-w-[22px] rounded-md border border-b-2 border-field-line bg-field px-1.5 py-0.5 text-center font-mono text-[11.5px] leading-[1.2] font-semibold text-fg in-[.btn-primary]:border-current/50 in-[.btn-primary]:bg-transparent in-[.btn-primary]:text-current">
      {children}
    </kbd>
  );
}
