import { createRoot } from "react-dom/client";
import { connectBackground } from "../../src/transport";
import { Popup } from "../../src/popup";
import "../../src/styles.css";
connectBackground();
createRoot(document.getElementById("root")!).render(<Popup />);
