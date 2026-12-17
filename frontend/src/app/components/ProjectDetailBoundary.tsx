import { Component, type ErrorInfo, type ReactNode } from "react";
import { ErrorModule } from "./DataState";

type Props = { children: ReactNode };
type State = { hasError: boolean };

export class ProjectDetailBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Error al mostrar el detalle del proyecto", error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <ErrorModule
          mensaje="Ocurrió un error al mostrar este proyecto. Recarga la vista para volver a intentarlo."
          onRetry={() => window.location.reload()}
        />
      );
    }
    return this.props.children;
  }
}
