import { FormFieldCheckbox } from '@restate/ui-form-field';
import { useRegisterDeploymentContext } from './Context';

export function UseHTTP11() {
  const { updateUseHttp11Arn, useHttp11 } = useRegisterDeploymentContext();

  return (
    <div>
      <div slot="title" className="mb-2 text-sm font-medium text-secondary">
        Use <code>HTTP/1.1</code>
      </div>
      <FormFieldCheckbox
        name="use_http_11"
        className="mt-0.5 self-baseline"
        value="true"
        checked={useHttp11}
        onChange={updateUseHttp11Arn}
      >
        <span
          slot="description"
          className="block text-0.5xs leading-5 text-muted"
        >
          Restate will discover the services over <code>HTTP/1.1</code>.
        </span>
      </FormFieldCheckbox>
    </div>
  );
}
