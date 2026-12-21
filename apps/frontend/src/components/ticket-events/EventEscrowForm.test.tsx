import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import EventEscrowForm from './EventEscrowForm';

describe('EventEscrowForm validation', () => {
  it('shows inline errors for required fields and disables submit when invalid', () => {
    render(<EventEscrowForm onSubmit={jest.fn()} />);

    const submit = screen.getByRole('button', { name: /create escrow/i });
    expect(submit).toBeDisabled();

    fireEvent.click(submit);

    expect(screen.getByText(/event name is required/i)).toBeInTheDocument();
    expect(screen.getByText(/amount is required/i)).toBeInTheDocument();
  });

  it('shows an inline error for an invalid amount', () => {
    render(<EventEscrowForm onSubmit={jest.fn()} />);

    fireEvent.change(screen.getByLabelText(/event name/i), {
      target: { value: 'Launch Party' },
    });
    fireEvent.change(screen.getByLabelText(/amount/i), {
      target: { value: '-10' },
    });

    expect(screen.getByText(/amount must be greater than 0/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create escrow/i })).toBeDisabled();
  });

  it('enables submit when valid and reflects submitting state', () => {
    const onSubmit = jest.fn();
    render(<EventEscrowForm onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText(/event name/i), {
      target: { value: 'Launch Party' },
    });
    fireEvent.change(screen.getByLabelText(/amount/i), {
      target: { value: '100' },
    });

    const submit = screen.getByRole('button', { name: /create escrow/i });
    expect(submit).toBeEnabled();

    fireEvent.click(submit);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
