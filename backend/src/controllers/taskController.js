import * as taskService from '../services/taskService.js';

export function listTasks(req, res, next) {
  try {
    const result = taskService.listTasks({
      status: req.query.status,
      priority: req.query.priority,
      q: req.query.q,
      dueBefore: req.query.dueBefore,
      sortBy: req.query.sortBy,
      sortOrder: req.query.sortOrder,
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 50,
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export function getTask(req, res, next) {
  try {
    const task = taskService.getTaskById(req.params.id);
    res.status(200).json({ task });
  } catch (err) {
    next(err);
  }
}

export function createTask(req, res, next) {
  try {
    const task = taskService.createTask(req.body);
    res.status(201).json({ task });
  } catch (err) {
    next(err);
  }
}

export function updateTask(req, res, next) {
  try {
    const task = taskService.updateTask(req.params.id, req.body);
    res.status(200).json({ task });
  } catch (err) {
    next(err);
  }
}

export function deleteTask(req, res, next) {
  try {
    const task = taskService.deleteTask(req.params.id);
    res.status(200).json({ deleted: true, task });
  } catch (err) {
    next(err);
  }
}
