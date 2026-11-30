import { createRoot } from "react-dom/client";
import App from "./app/App";
import { aplicarTemaGuardado } from "./app/lib/tema";
import "./styles/index.css";

aplicarTemaGuardado();
createRoot(document.getElementById("root")!).render(<App />);
