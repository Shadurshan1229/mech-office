import { expect, test } from "vitest";
import { copyName, savedExtension } from "./officeFile";

test("copies get a name of their own", () => {
  const name = (file: string, app: "write" | "grid" | "deck" = "write") => copyName(app, file, " - {tool}");
  expect(name("Report.docx")).toBe("Report - edited.docx");
  expect(name("Report (2).docx")).toBe("Report (2) - edited.docx");
  expect(name("Report - edited.docx")).toBe("Report - edited.docx");
  expect(name("Report - edited (3).docx")).toBe("Report - edited.docx");
  expect(name("v1.2 plan.csv", "grid")).toBe("v1.2 plan - edited.xlsx");
});

test("macros and templates keep their type", () => {
  expect(savedExtension("write", "a.DOCM")).toBe("docm");
  expect(savedExtension("deck", "a.ppsx")).toBe("ppsx");
  expect(savedExtension("grid", "a.xlsm")).toBe("xlsx");
});
