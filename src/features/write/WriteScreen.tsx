import type { EditorProps } from "../office/OfficeLayer";

export function WriteScreen({ doc }: EditorProps) {
  return <p>{doc.name}</p>;
}
