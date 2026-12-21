export const PROJECTS_CHANGED_EVENT = 'tideline:projects-changed'

/** 通知侧栏卷宗列表刷新（新建/删除项目、上传材料、完成讲述后调用） */
export function notifyProjectsChanged() {
  window.dispatchEvent(new CustomEvent(PROJECTS_CHANGED_EVENT))
}
