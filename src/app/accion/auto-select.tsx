"use client";

/** A filter that applies as soon as it changes. */
export default function AutoSelect({ children, ...props }: React.ComponentProps<"select">) {
  return <select {...props} onChange={(event) => event.currentTarget.form?.requestSubmit()}>{children}</select>;
}
