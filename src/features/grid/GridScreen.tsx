import type { EditorProps } from "../office/OfficeLayer";

export function GridScreen({ doc }: EditorProps) {
  return <p>{doc.name}</p>;
}
