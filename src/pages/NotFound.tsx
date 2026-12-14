import { Button, Result } from 'antd';
import DocumentHead from '@/components/DocumentHead';
import { useNavigate } from 'react-router-dom';

const NotFound = () => {
  const navigate = useNavigate();

  return (
    <>
      <DocumentHead title="页面未找到 — FrankPitwall" description="请求的 FrankPitwall 页面不存在" robots="noindex" />
      <Result
        status="404"
        title="页面未找到"
        subTitle="这个页面不存在，或链接已经失效。"
        extra={(
          <Button type="primary" onClick={() => navigate('/', { replace: true })}>
            返回数据中心
          </Button>
        )}
      />
    </>
  );
};

export default NotFound;
