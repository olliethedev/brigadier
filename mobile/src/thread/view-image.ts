// Opens a reply's image by its path, given by the thread; apart from Markdown so the image views can read it.
import { createContext } from "react";

export const ViewImage = createContext<((path: string) => void) | null>(null);
