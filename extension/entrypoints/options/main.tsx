import { createRoot } from "react-dom/client";
import { connectBackground } from "../../src/transport";
import { Options } from "../../src/options";
import "../../src/styles.css";
connectBackground();
createRoot(document.getElementById("root")!).render(<Options />);
