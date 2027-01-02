import { createRef } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Sun } from 'lucide-react';

import { Alert } from './alert';
import { Button } from './button';
import { Modal } from './dialog';
import { Field } from './field';
import { Input } from './input';
import { Kbd } from './kbd';
import { Skeleton } from './skeleton';
import { PasswordInput } from './password-input';
import { Progress } from './progress';
import { SelectField } from './select';
import { Toggle } from './switch';
import { TooltipLabel } from './tooltip';

describe('Button', () => {
  it('renders a native button of type button by default', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    const btn = screen.getByRole('button', { name: 'Save' });
    expect(btn).toHaveAttribute('type', 'button');
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(btn).not.toHaveAttribute('aria-busy');
  });

  it('supports submit buttons and every visual variant/size', () => {
    const variants = ['primary', 'secondary', 'outline', 'ghost', 'destructive'] as const;
    const sizes = ['sm', 'md', 'lg', 'icon', 'icon-sm'] as const;
    const { container } = render(
      <>
        <Button type="submit">Submit</Button>
        {variants.map((variant) => (
          <Button key={variant} variant={variant} size={sizes[0]}>
            {variant}
          </Button>
        ))}
        {sizes.map((size) => (
          <Button key={size} size={size} aria-label={size} />
        ))}
      </>
    );
    expect(screen.getByRole('button', { name: 'Submit' })).toHaveAttribute('type', 'submit');
    expect(container.querySelectorAll('button')).toHaveLength(1 + variants.length + sizes.length);
  });

  it('shows a spinner, disables interaction and exposes aria-busy while loading', () => {
    render(
      <Button loading onClick={() => {}}>
        Saving
      </Button>
    );
    const btn = screen.getByRole('button', { name: 'Saving' });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
    expect(btn.querySelector('svg')).not.toBeNull();
  });

  it('forwards refs and respects an explicit disabled prop', () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <Button ref={ref} disabled>
        Locked
      </Button>
    );
    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
    expect(ref.current).toBeDisabled();
  });
});

describe('Input', () => {
  it('defaults to type text and forwards refs', () => {
    const ref = createRef<HTMLInputElement>();
    render(<Input ref={ref} placeholder="Name" />);
    expect(ref.current).toHaveAttribute('type', 'text');
    expect(screen.getByPlaceholderText('Name')).toBe(ref.current);
  });

  it('passes through explicit types', () => {
    render(<Input type="email" aria-label="Email" />);
    expect(screen.getByLabelText('Email')).toHaveAttribute('type', 'email');
  });
});

describe('PasswordInput', () => {
  it('toggles between password and text with an accessible label', async () => {
    const user = userEvent.setup();
    const ref = createRef<HTMLInputElement>();
    render(<PasswordInput ref={ref} aria-label="Master password" />);
    const input = screen.getByLabelText('Master password');
    expect(input).toHaveAttribute('type', 'password');
    expect(ref.current).toBe(input);

    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    expect(input).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    await user.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(input).toHaveAttribute('type', 'password');
  });
});

describe('Field', () => {
  it('renders the label, control and error message with an id', () => {
    render(
      <Field label="Email" htmlFor="email" error="Email is required">
        <input id="email" />
      </Field>
    );
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    const error = screen.getByRole('alert');
    expect(error).toHaveTextContent('Email is required');
    expect(error).toHaveAttribute('id', 'email-error');
  });

  it('renders a hint when there is no error', () => {
    render(
      <Field label="Hotkey" htmlFor="hotkey" hint="Press Enter to save">
        <input id="hotkey" />
      </Field>
    );
    expect(screen.getByText('Press Enter to save')).toBeInTheDocument();
  });

  it('omits messages and the error id when neither is provided', () => {
    render(
      <Field label="Plain" error="oops">
        <input />
      </Field>
    );
    expect(screen.getByRole('alert')).not.toHaveAttribute('id');
    expect(screen.queryByText('Press Enter to save')).not.toBeInTheDocument();
  });

  it('renders nothing below the control when there is no error or hint', () => {
    const { container } = render(
      <Field label="Bare">
        <input aria-label="Bare" />
      </Field>
    );
    expect(container.querySelector('p')).toBeNull();
  });
});

describe('Alert', () => {
  it('uses role status by default and for info', () => {
    render(
      <>
        <Alert>Neutral</Alert>
        <Alert variant="info">Heads up</Alert>
      </>
    );
    expect(screen.getByText('Neutral')).toHaveAttribute('role', 'status');
    expect(screen.getByText('Heads up')).toHaveAttribute('role', 'status');
  });

  it('uses role alert for destructive callouts', () => {
    render(<Alert variant="destructive">Bad news</Alert>);
    expect(screen.getByRole('alert')).toHaveTextContent('Bad news');
  });
});

describe('Progress', () => {
  it('exposes the clamped percentage and fills the bar accordingly', () => {
    const { rerender } = render(<Progress value={0.5} aria-label="Filling" />);
    const bar = screen.getByRole('progressbar', { name: 'Filling' });
    expect(bar).toHaveAttribute('aria-valuenow', '50');
    expect(bar.firstElementChild).toHaveStyle({ width: '50%' });

    rerender(<Progress value={-2} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByRole('progressbar').firstElementChild).toHaveStyle({ width: '0%' });

    rerender(<Progress value={3} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    expect(screen.getByRole('progressbar').firstElementChild).toHaveStyle({ width: '100%' });
  });
});

describe('Skeleton and Kbd', () => {
  it('renders an aria-hidden placeholder and a key cap', () => {
    render(
      <>
        <Skeleton className="h-4 w-10" />
        <Kbd>Esc</Kbd>
      </>
    );
    const skeleton = document.querySelector('[aria-hidden="true"]');
    expect(skeleton).toHaveClass('h-4', 'w-10');
    expect(screen.getByText('Esc').tagName).toBe('KBD');
  });
});

describe('Toggle', () => {
  it('reflects the checked state and reports toggles', async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(<Toggle checked={false} onCheckedChange={onCheckedChange} aria-label="Enable" />);
    const toggle = screen.getByRole('switch', { name: 'Enable' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await user.click(toggle);
    expect(onCheckedChange).toHaveBeenCalledWith(true, expect.anything());
  });
});

describe('SelectField', () => {
  it('shows the selected option with its icon and emits changes', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <SelectField
        aria-label="Color theme"
        value="light"
        onValueChange={onValueChange}
        options={[
          { value: 'light', label: 'Light', icon: <Sun data-testid="sun-icon" /> },
          { value: 'dark', label: 'Dark' },
        ]}
      />
    );
    const trigger = screen.getByRole('combobox', { name: 'Color theme' });
    expect(trigger).toHaveTextContent('Light');
    expect(screen.getByTestId('sun-icon')).toBeInTheDocument();

    await user.click(trigger);
    const option = await screen.findByRole('option', { name: 'Dark' });
    await user.click(option);
    expect(onValueChange).toHaveBeenCalledWith('dark');
  });

  it('renders options without icons and handles values not present in options', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <SelectField
        aria-label="Auto lock"
        value="missing"
        onValueChange={onValueChange}
        options={[
          { value: 'never', label: 'Never' },
          { value: 'on_idle', label: 'On idle' },
        ]}
      />
    );
    const trigger = screen.getByRole('combobox', { name: 'Auto lock' });
    await user.click(trigger);
    const option = await screen.findByRole('option', { name: 'Never' });
    await user.click(option);
    expect(onValueChange).toHaveBeenCalledWith('never');
  });
});

describe('Modal', () => {
  it('renders title, description and children and closes via the X button', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <Modal
        open
        onOpenChange={onOpenChange}
        title="Update available"
        description="Version 2 is ready"
      >
        <p>Release notes</p>
      </Modal>
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Update available' })).toBeInTheDocument();
    expect(screen.getByText('Version 2 is ready')).toBeInTheDocument();
    expect(screen.getByText('Release notes')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything());
  });

  it('renders without an optional title or description', () => {
    render(
      <Modal open onOpenChange={() => {}}>
        <p>Body only</p>
      </Modal>
    );
    expect(screen.getByText('Body only')).toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });
});

describe('TooltipLabel', () => {
  it('shows its label when the trigger receives focus', async () => {
    render(
      <TooltipLabel label="Copy password">
        <button type="button">Trigger</button>
      </TooltipLabel>
    );
    const trigger = screen.getByText('Trigger').parentElement as HTMLElement;
    await act(async () => {
      fireEvent.focus(trigger);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    await waitFor(() => expect(screen.getByText('Copy password')).toBeInTheDocument());
  });
});
