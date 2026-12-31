import { useEffect, useState } from 'react';

const INITIAL_VALUES = {
  title: '',
  description: '',
  status: 'pending',
  priority: 'medium',
  dueDate: '',
};

export function TaskForm({ initialTask = null, isSubmitting = false, serverError = '', onSubmit, onCancel }) {
  const [values, setValues] = useState(INITIAL_VALUES);
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (initialTask) {
      setValues({
        title: initialTask.title || '',
        description: initialTask.description || '',
        status: initialTask.status || 'pending',
        priority: initialTask.priority || 'medium',
        dueDate: initialTask.dueDate || '',
      });
    } else {
      setValues(INITIAL_VALUES);
    }
    setErrors({});
  }, [initialTask]);

  function validate(current) {
    const nextErrors = {};
    const trimmedTitle = current.title.trim();
    const trimmedDesc = current.description.trim();

    if (!trimmedTitle) {
      nextErrors.title = 'Title is required.';
    } else if (trimmedTitle.length > 160) {
      nextErrors.title = 'Title must be 160 characters or fewer.';
    }

    if (!trimmedDesc) {
      nextErrors.description = 'Description is required.';
    } else if (trimmedDesc.length > 2000) {
      nextErrors.description = 'Description must be 2000 characters or fewer.';
    }

    if (current.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(current.dueDate)) {
      nextErrors.dueDate = 'Please enter a valid YYYY-MM-DD date.';
    }

    return nextErrors;
  }

  function handleChange(field, value) {
    const next = { ...values, [field]: value };
    setValues(next);
    if (errors[field]) {
      const updatedErrors = { ...errors };
      delete updatedErrors[field];
      setErrors(updatedErrors);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    const nextErrors = validate(values);
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    onSubmit({
      title: values.title.trim(),
      description: values.description.trim(),
      status: values.status,
      priority: values.priority,
      dueDate: values.dueDate ? values.dueDate : null,
    });
  }

  return (
    <form className="task-form" onSubmit={handleSubmit} noValidate>
      {serverError && (
        <div className="form-alert" role="alert">
          {serverError}
        </div>
      )}

      <div className="form-field">
        <label htmlFor="task-title">
          Title <span className="required">*</span>
        </label>
        <input
          id="task-title"
          type="text"
          className={`input ${errors.title ? 'input-invalid' : ''}`}
          placeholder="e.g. Fix OAuth login redirect loop"
          value={values.title}
          onChange={(e) => handleChange('title', e.target.value)}
          maxLength={160}
          required
        />
        {errors.title && <span className="field-error">{errors.title}</span>}
      </div>

      <div className="form-field">
        <label htmlFor="task-description">
          Description <span className="required">*</span>
        </label>
        <textarea
          id="task-description"
          rows={4}
          className={`textarea ${errors.description ? 'input-invalid' : ''}`}
          placeholder="Describe symptoms, scope, or acceptance criteria..."
          value={values.description}
          onChange={(e) => handleChange('description', e.target.value)}
          maxLength={2000}
          required
        />
        {errors.description && <span className="field-error">{errors.description}</span>}
      </div>

      <div className="form-row">
        <div className="form-field">
          <label htmlFor="task-status">Status</label>
          <select
            id="task-status"
            className="select"
            value={values.status}
            onChange={(e) => handleChange('status', e.target.value)}
          >
            <option value="pending">Pending</option>
            <option value="in_progress">In Progress</option>
            <option value="completed">Completed</option>
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="task-priority">Priority</label>
          <select
            id="task-priority"
            className="select"
            value={values.priority}
            onChange={(e) => handleChange('priority', e.target.value)}
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </div>

        <div className="form-field">
          <label htmlFor="task-due-date">Due Date</label>
          <input
            id="task-due-date"
            type="date"
            className={`input ${errors.dueDate ? 'input-invalid' : ''}`}
            value={values.dueDate}
            onChange={(e) => handleChange('dueDate', e.target.value)}
          />
          {errors.dueDate && <span className="field-error">{errors.dueDate}</span>}
        </div>
      </div>

      <div className="modal-footer">
        <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={isSubmitting}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
          {isSubmitting ? 'Saving...' : initialTask ? 'Save Changes' : 'Create Task'}
        </button>
      </div>
    </form>
  );
}
