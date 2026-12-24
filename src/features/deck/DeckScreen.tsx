import type { EditorProps } from "../office/OfficeLayer";

export function DeckScreen({ doc }: EditorProps) {
  return <p>{doc.name}</p>;
}
